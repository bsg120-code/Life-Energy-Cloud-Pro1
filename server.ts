import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  AccountType,
  OVERAGE_TOKEN_PRICE_KRW,
  PRICING_PLANS,
  PRICING_PLAN_LIST,
  PlanId,
  TOKEN_TOPUP_PACKS,
} from './lib/plans.ts';
import {
  authenticateUser,
  createOrder,
  createSession,
  createUser,
  deductTimerTokens,
  deleteSession,
  getOrderById,
  getOrdersByUserId,
  getSettlementAccounts,
  getUserById,
  getUserBySessionToken,
  markOrderPaid,
  saveSettlementAccounts,
  updateUserAccountType,
} from './lib/db.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_COOKIE = 'lec_session';

const TOSS_CLIENT_KEY = (process.env.TOSS_CLIENT_KEY || '').trim();
const TOSS_SECRET_KEY = (process.env.TOSS_SECRET_KEY || '').trim();

if (TOSS_CLIENT_KEY.startsWith('live_ck_') || TOSS_SECRET_KEY.startsWith('live_sk_')) {
  console.error(
    '❌ 실결제 키(live_ck_ / live_sk_)는 사용할 수 없습니다. 테스트 키(test_ck_ / test_sk_)만 사용해 주세요.'
  );
  process.exit(1);
}

const isTossConfigured = Boolean(
  TOSS_CLIENT_KEY.startsWith('test_') && TOSS_SECRET_KEY.startsWith('test_')
);

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

function setSessionCookie(res: Response, token: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd && process.env.ALLOW_HTTP_COOKIE !== 'true',
    maxAge: 1000 * 60 * 60 * 24 * 14,
    path: '/',
  });
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY 환경 변수가 설정되어 있지 않습니다. .env 파일을 확인해 주세요.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface ChatHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

interface GroundingSource {
  title: string;
  uri: string;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'life-energy-cloud-pro',
      tossConfigured: isTossConfigured,
      tossMode: isTossConfigured ? 'test' : 'mock',
    });
  });

  // Pricing plans (server is the single source of truth for KRW amounts & tokens)
  app.get('/api/plans', (_req, res) => {
    res.json({
      plans: PRICING_PLAN_LIST,
      topupPacks: TOKEN_TOPUP_PACKS,
      overageRates: OVERAGE_TOKEN_PRICE_KRW,
      tossClientKey: isTossConfigured ? TOSS_CLIENT_KEY : null,
      mode: isTossConfigured ? 'test' : 'mock',
    });
  });

  // Auth: Register
  app.post('/api/auth/register', (req, res) => {
    try {
      const { email, name, phone, password, accountType, referralCode } = req.body ?? {};
      if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: '올바른 이메일 주소를 입력해 주세요.' });
        return;
      }
      if (!name || typeof name !== 'string' || name.trim().length < 2) {
        res.status(400).json({ error: '이름(닉네임)은 2자 이상 입력해 주세요.' });
        return;
      }
      const phoneDigits = typeof phone === 'string' ? phone.replace(/[^0-9]/g, '') : '';
      if (phoneDigits.length < 9 || phoneDigits.length > 12) {
        res.status(400).json({ error: '올바른 전화번호(예: 010-1234-5678)를 입력해 주세요.' });
        return;
      }
      if (!password || typeof password !== 'string' || password.length < 6) {
        res.status(400).json({ error: '비밀번호는 6자 이상 입력해 주세요.' });
        return;
      }

      const normalizedType: AccountType = accountType === 'enterprise' ? 'enterprise' : 'personal';
      const user = createUser(
        email,
        name,
        phone,
        password,
        normalizedType,
        typeof referralCode === 'string' ? referralCode : undefined
      );
      const token = createSession(user.id);
      setSessionCookie(res, token);
      res.status(201).json({ user, orders: [] });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '회원가입 중 오류가 발생했습니다.';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: '이미 가입된 이메일 주소입니다.' });
        return;
      }
      res.status(500).json({ error: msg });
    }
  });

  // Auth: Login
  app.post('/api/auth/login', (req, res) => {
    try {
      const { email, password } = req.body ?? {};
      if (!email || !password) {
        res.status(400).json({ error: '이메일과 비밀번호를 입력해 주세요.' });
        return;
      }
      const user = authenticateUser(String(email), String(password));
      if (!user) {
        res.status(401).json({ error: '이메일 또는 비밀번호가 올바르지 않습니다.' });
        return;
      }
      const token = createSession(user.id);
      setSessionCookie(res, token);
      const orders = getOrdersByUserId(user.id);
      res.json({ user, orders });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : '로그인 중 오류가 발생했습니다.',
      });
    }
  });

  // Auth: Logout
  app.post('/api/auth/logout', (req, res) => {
    const cookies = parseCookies(req);
    if (cookies[SESSION_COOKIE]) {
      deleteSession(cookies[SESSION_COOKIE]);
    }
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  // Auth: Current user
  app.get('/api/auth/me', (req, res) => {
    const cookies = parseCookies(req);
    const user = getUserBySessionToken(cookies[SESSION_COOKIE]);
    if (!user) {
      res.json({ user: null, orders: [] });
      return;
    }
    const orders = getOrdersByUserId(user.id);
    res.json({ user, orders });
  });

  // Auth: Switch personal / enterprise account type
  app.post('/api/auth/account-type', (req, res) => {
    const cookies = parseCookies(req);
    const user = getUserBySessionToken(cookies[SESSION_COOKIE]);
    if (!user) {
      res.status(401).json({ error: '로그인이 필요합니다.' });
      return;
    }
    const accountType: AccountType = req.body?.accountType === 'enterprise' ? 'enterprise' : 'personal';
    const updated = updateUserAccountType(user.id, accountType);
    res.json({ user: updated });
  });

  // Usage: Deduct tokens when starting a timer
  // < 1 hour (< 3600s): 1 token per 30 min | >= 1 hour (>= 3600s): 1 token per 1 hour
  app.post('/api/usage/start-timer', (req, res) => {
    const cookies = parseCookies(req);
    const user = getUserBySessionToken(cookies[SESSION_COOKIE]);
    if (!user) {
      res.status(401).json({ error: '로그인이 필요합니다.' });
      return;
    }

    const durationSeconds = Number(req.body?.durationSeconds ?? 0);
    const isContinuous = Boolean(req.body?.isContinuous);
    const result = deductTimerTokens(user.id, durationSeconds, isContinuous);

    if (!result.ok) {
      const rate = OVERAGE_TOKEN_PRICE_KRW[user.account_type];
      const billableTokens = Math.max(2, result.shortageTokens);
      const additionalAmountKrw = Math.max(1000, billableTokens * rate);
      res.status(402).json({
        ok: false,
        error: `필요 토큰(${result.requiredTokens}토큰)보다 보유 토큰(${user.token_balance}토큰)이 부족합니다.`,
        user: result.user,
        requiredTokens: result.requiredTokens,
        shortageTokens: result.shortageTokens,
        additionalAmountKrw,
      });
      return;
    }

    res.json({
      ok: true,
      user: result.user,
      requiredTokens: result.requiredTokens,
    });
  });

  // Payments: Prepare order (server determines price in KRW and tokens)
  app.post('/api/payments/prepare', (req, res) => {
    const cookies = parseCookies(req);
    const user = getUserBySessionToken(cookies[SESSION_COOKIE]);
    if (!user) {
      res.status(401).json({ error: '결제를 진행하려면 먼저 로그인 또는 회원가입을 해주세요.' });
      return;
    }

    const planId = String(req.body?.planId || '') as PlanId;
    const requestedType: AccountType =
      req.body?.accountType === 'enterprise' || req.body?.accountType === 'personal'
        ? req.body.accountType
        : user.account_type;

    const effectiveUser =
      requestedType !== user.account_type ? updateUserAccountType(user.id, requestedType) : user;

    let orderName = '';
    let amount = 0;
    let tokensGranted = 0;

    if (planId === 'overage_settlement') {
      const rawShortage = Number(req.body?.shortageTokens ?? 2);
      const tokensToGrant = Math.max(2, Math.min(500, Math.ceil(rawShortage)));
      const rate = OVERAGE_TOKEN_PRICE_KRW[effectiveUser.account_type];
      amount = Math.max(1000, tokensToGrant * rate);
      orderName = `부족 토큰 추가 결제 (${tokensToGrant}토큰 · ${
        effectiveUser.account_type === 'enterprise' ? '기업용' : '개인용'
      })`;
      tokensGranted = tokensToGrant;
    } else {
      const topup = TOKEN_TOPUP_PACKS.find((p) => p.id === planId);
      if (topup) {
        amount = topup.priceKrw[effectiveUser.account_type];
        orderName = `${topup.name} (${
          effectiveUser.account_type === 'enterprise' ? '기업용' : '개인용'
        })`;
        tokensGranted = topup.tokens;
      } else {
        const plan = PRICING_PLANS[planId as keyof typeof PRICING_PLANS];
        if (!plan) {
          res.status(400).json({ error: '유효하지 않은 요금제입니다.' });
          return;
        }
        amount = plan.priceKrw;
        orderName = plan.name;
        tokensGranted = plan.tokens;
      }
    }

    const orderId = `LEC_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const order = createOrder({
      orderId,
      userId: effectiveUser.id,
      planId,
      orderName,
      amount,
      tokensGranted,
    });

    const devAmount = Math.round(order.amount * 0.2);
    const distAmount = order.amount - devAmount;

    res.json({
      orderId: order.order_id,
      orderName: order.order_name,
      amount: order.amount,
      splitAmount: {
        developerPercent: 20,
        distributorPercent: 80,
        developerAmount: devAmount,
        distributorAmount: distAmount,
      },
      tokensGranted: order.tokens_granted,
      currency: order.currency,
      customerName: effectiveUser.name,
      customerEmail: effectiveUser.email,
      customerMobilePhone: effectiveUser.phone ? effectiveUser.phone.replace(/[^0-9]/g, '') : undefined,
      customerKey: `lec_user_${effectiveUser.id}`,
      tossClientKey: isTossConfigured ? TOSS_CLIENT_KEY : null,
      mode: isTossConfigured ? 'test' : 'mock',
    });
  });

  // Settlement Bank Accounts & Direct Server URL Deployment Gate
  app.get('/api/deployment/status', (_req, res) => {
    const accounts = getSettlementAccounts();
    const canDeploy = Boolean(
      accounts.is_locked && accounts.dev_account_number && accounts.dist_account_number
    );
    res.json({
      canDeploy,
      accounts,
      publicServerUrl: (process.env.APP_URL || '').trim(),
    });
  });

  app.get('/api/settlement/accounts', (_req, res) => {
    res.json({ accounts: getSettlementAccounts() });
  });

  app.post('/api/settlement/accounts', (req, res) => {
    const {
      dev_bank_name,
      dev_account_number,
      dev_account_holder,
      dist_bank_name,
      dist_account_number,
      dist_account_holder,
      devAdminKey,
    } = req.body ?? {};

    if (
      !dev_bank_name?.trim() ||
      !dev_account_number?.trim() ||
      !dev_account_holder?.trim() ||
      !dist_bank_name?.trim() ||
      !dist_account_number?.trim() ||
      !dist_account_holder?.trim()
    ) {
      res.status(400).json({ error: '개발자(20%)와 배포자(80%) 통장 계좌 정보를 모두 입력해 주세요.' });
      return;
    }

    const current = getSettlementAccounts();
    if (current.is_locked) {
      const expectedKey = (process.env.DEV_ADMIN_KEY || 'dev-admin-2026').trim();
      if (!devAdminKey || String(devAdminKey).trim() !== expectedKey) {
        res.status(403).json({
          error: '계좌는 1회 등록 후 고정되었습니다. 변경하려면 개발자 전용 변경 키가 필요합니다.',
        });
        return;
      }
    }

    const saved = saveSettlementAccounts({
      dev_bank_name,
      dev_account_number,
      dev_account_holder,
      dist_bank_name,
      dist_account_number,
      dist_account_holder,
    });
    res.json({ ok: true, accounts: saved });
  });

  // Bank transfer confirmation (20% Developer + 80% Distributor split)
  app.post('/api/payments/bank-transfer/confirm', (req, res) => {
    try {
      const { orderId, depositorName } = req.body ?? {};
      if (!orderId) {
        res.status(400).json({ error: '주문 번호가 필요합니다.' });
        return;
      }
      const order = getOrderById(String(orderId));
      if (!order) {
        res.status(404).json({ error: '주문을 찾을 수 없습니다.' });
        return;
      }
      if (order.status === 'PAID') {
        const user = getUserById(order.user_id);
        res.json({ ok: true, alreadyPaid: true, order, user });
        return;
      }

      const accounts = getSettlementAccounts();
      if (!accounts.dev_account_number || !accounts.dist_account_number) {
        res.status(400).json({ error: '개발자(20%) 및 배포자(80%) 입금 계좌가 먼저 등록되어야 합니다.' });
        return;
      }

      const devAmount = Math.round(order.amount * 0.2);
      const distAmount = order.amount - devAmount;
      const result = markOrderPaid({
        orderId: order.order_id,
        paymentKey: `bank_split_${Date.now()}`,
        method: `통장입금(개발자20% ${devAmount.toLocaleString('ko-KR')}원 / 배포자80% ${distAmount.toLocaleString('ko-KR')}원${
          depositorName ? ` · 입금자:${String(depositorName).trim()}` : ''
        })`,
        receiptUrl: null,
      });
      const orders = getOrdersByUserId(result.user.id);
      res.json({ ok: true, order: result.order, user: result.user, orders });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : '통장입금 확인 처리 중 오류가 발생했습니다.',
      });
    }
  });

  // Payments: Confirm order (verifies amount & currency on server)
  app.post('/api/payments/confirm', async (req, res) => {
    try {
      const { paymentKey, orderId, amount } = req.body ?? {};
      if (!paymentKey || !orderId || amount === undefined) {
        res.status(400).json({ error: '결제 확인 파라미터가 부족합니다.' });
        return;
      }

      const order = getOrderById(String(orderId));
      if (!order) {
        res.status(404).json({ error: '주문 정보를 찾을 수 없습니다.' });
        return;
      }

      // Idempotency guard
      if (order.status === 'PAID') {
        const user = getUserById(order.user_id);
        res.json({ ok: true, alreadyPaid: true, order, user });
        return;
      }

      const numericAmount = Number(amount);
      if (!Number.isFinite(numericAmount) || numericAmount !== order.amount) {
        res.status(400).json({
          error: `결제 금액 검증에 실패했습니다. (주문 금액: ${order.amount}원, 요청 금액: ${amount}원)`,
        });
        return;
      }

      const keyStr = String(paymentKey);
      let method = '카드(테스트)';
      let receiptUrl: string | null = null;

      if (isTossConfigured && !keyStr.startsWith('mock_')) {
        const authToken = Buffer.from(`${TOSS_SECRET_KEY}:`).toString('base64');
        const tossResp = await fetch('https://api.tosspayments.com/v1/payments/confirm', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            paymentKey: keyStr,
            orderId: order.order_id,
            amount: order.amount,
          }),
        });

        const tossData = (await tossResp.json()) as {
          status?: string;
          totalAmount?: number;
          currency?: string;
          method?: string;
          receipt?: { url?: string };
          message?: string;
          code?: string;
        };

        if (!tossResp.ok) {
          res.status(400).json({
            error: tossData.message || `토스페이먼츠 승인 실패 (${tossData.code || tossResp.status})`,
          });
          return;
        }

        if (tossData.totalAmount !== order.amount || tossData.currency !== 'KRW') {
          res.status(400).json({
            error: '토스페이먼츠 승인 응답의 금액 또는 통화(KRW)가 주문과 일치하지 않습니다.',
          });
          return;
        }

        method = tossData.method || '토스페이먼츠 테스트';
        receiptUrl = tossData.receipt?.url ?? null;
      } else if (!isTossConfigured && keyStr.startsWith('mock_')) {
        method = '모의 테스트 결제 (테스트 키 미설정)';
      } else {
        res.status(400).json({ error: '유효하지 않은 결제 승인 요청입니다.' });
        return;
      }

      const result = markOrderPaid({
        orderId: order.order_id,
        paymentKey: keyStr,
        method,
        receiptUrl,
      });

      const orders = getOrdersByUserId(result.user.id);
      res.json({ ok: true, order: result.order, user: result.user, orders });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : '결제 승인 처리 중 오류가 발생했습니다.',
      });
    }
  });

  app.post('/api/chat', async (req, res) => {
    try {
      const {
        message,
        history = [],
        useSearch = true,
        fastMode = false,
        activeSourceContext = '',
      }: {
        message: string;
        history?: ChatHistoryTurn[];
        useSearch?: boolean;
        fastMode?: boolean;
        activeSourceContext?: string;
      } = req.body ?? {};

      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: '질문 내용을 입력해 주세요.' });
        return;
      }

      const ai = getGeminiClient();
      const model = fastMode && !useSearch ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

      const systemInstruction = [
        '당신은 Life Energy Cloud Pro의 전문 AI 라이프 에너지 어드바이저입니다.',
        '사용자의 생체 리듬 회복(기본 충전, 15분 파워 냅 휴식, 생체에너지 연속 스트림), 정밀 온도·시간 조리(돼지고기 22분 정밀 타이머, 소고기 41분 숙성 및 열순환), 바이오 고형체(8시간)·액상(72시간) 안정화, 슈만 공명(7.83Hz) 및 528Hz 주파수, 최신 웰니스·영양·에너지 효율 트렌드에 대해 정확하고 실용적인 한국어 답변을 제공합니다.',
        activeSourceContext ? `현재 앱 상태 컨텍스트: ${activeSourceContext}` : '',
        '답변은 명료하고 구조화된 한국어로 작성하며, 과장된 의학적 단정 대신 실질적이고 안전한 가이드를 제공합니다. 웹 검색 도구를 사용한 경우 최신 근거를 반영해 답변하세요.',
      ]
        .filter(Boolean)
        .join('\n');

      const contents = [
        ...history
          .filter((h) => h && (h.role === 'user' || h.role === 'model') && typeof h.text === 'string' && h.text.trim())
          .slice(-20)
          .map((h) => ({
            role: h.role,
            parts: [{ text: h.text }],
          })),
        {
          role: 'user' as const,
          parts: [{ text: message.trim() }],
        },
      ];

      const config: Record<string, unknown> = {
        systemInstruction,
      };

      if (useSearch) {
        config.tools = [{ googleSearch: {} }];
      }

      if (model === 'gemini-4-hydrogen') {
        config.thinkingConfig = {
          thinkingLevel: fastMode ? ThinkingLevel.LOW : ThinkingLevel.MEDIUM,
        };
      }

      const response = await ai.models.generateContent({
        model,
        contents,
        config,
      });

      const text = response.text ?? '응답을 생성하지 못했습니다.';
      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const seenUris = new Set<string>();
      const sources: GroundingSource[] = [];

      for (const chunk of rawChunks) {
        const web = (chunk as { web?: { uri?: string; title?: string } })?.web;
        if (web?.uri && !seenUris.has(web.uri)) {
          seenUris.add(web.uri);
          sources.push({
            uri: web.uri,
            title: web.title || web.uri,
          });
        }
      }

      res.json({
        text,
        sources,
        modelUsed: model,
      });
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : '알 수 없는 서버 오류가 발생했습니다.';
      const statusCode =
        typeof (error as { status?: number })?.status === 'number'
          ? (error as { status: number }).status
          : 500;
      res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
        error: errMsg,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Life Energy Cloud Pro server running at http://0.0.0.0:${PORT} (Toss Payments: ${
        isTossConfigured ? 'TEST MODE' : 'MOCK MODE - set test_ck_/test_sk_ in .env'
      })`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
