import React, { useEffect, useMemo, useState } from 'react';

export type AccountType = 'personal' | 'enterprise';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  phone: string | null;
  account_type: AccountType;
  membership_status: 'pending' | 'active';
  plan_id: string | null;
  token_balance: number;
  overage_seconds: number;
  total_used_seconds: number;
  referral_code: string;
  referred_by_user_id: number | null;
  referral_count: number;
  referral_bonus_tokens: number;
  paid_at: string | null;
  created_at: string;
}

export interface OrderRecord {
  order_id: string;
  plan_id: string;
  order_name: string;
  amount: number;
  tokens_granted: number;
  currency: string;
  status: 'READY' | 'PAID' | 'FAILED';
  method: string | null;
  receipt_url: string | null;
  approved_at: string | null;
  created_at: string;
}

export interface PlanItem {
  id: string;
  category: AccountType;
  name: string;
  badge: string;
  priceKrw: number;
  tokens: number;
  billingLabel: string;
  summary: string;
  features: string[];
  recommended?: boolean;
}

export interface TopupPackItem {
  id: string;
  name: string;
  tokens: number;
  priceKrw: Record<AccountType, number>;
}

export interface SettlementAccountsState {
  dev_bank_name: string;
  dev_account_number: string;
  dev_account_holder: string;
  dist_bank_name: string;
  dist_account_number: string;
  dist_account_holder: string;
  is_locked: boolean;
}

declare global {
  interface Window {
    TossPayments?: (clientKey: string) => {
      payment: (opts: { customerKey: string }) => {
        requestPayment: (params: Record<string, unknown>) => Promise<void>;
      };
    };
  }
}

interface AuthPaymentModalProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser | null;
  orders: OrderRecord[];
  onAuthSuccess: (user: AuthUser | null, orders: OrderRecord[]) => void;
  onShowToast: (message: string, tone?: 'success' | 'warning' | 'info') => void;
}

export const AuthPaymentModal: React.FC<AuthPaymentModalProps> = ({
  open,
  onClose,
  user,
  orders,
  onAuthSuccess,
  onShowToast,
}) => {
  const [authTab, setAuthTab] = useState<'register' | 'login'>('register');
  const [accountType, setAccountType] = useState<AccountType>('personal');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem('lec_pro_ref') || '';
  });
  const [publicServerUrl, setPublicServerUrl] = useState('');

  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [topupPacks, setTopupPacks] = useState<TopupPackItem[]>([]);
  const [overageRates, setOverageRates] = useState<Record<AccountType, number>>({
    personal: 500,
    enterprise: 400,
  });
  const [selectedPlanId, setSelectedPlanId] = useState<string>('personal_basic');
  const [paymentMethod, setPaymentMethod] = useState<'toss' | 'bank_split'>('toss');
  const [tossMode, setTossMode] = useState<'test' | 'mock'>('mock');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mockOrder, setMockOrder] = useState<{
    orderId: string;
    orderName: string;
    amount: number;
    tokensGranted: number;
  } | null>(null);
  const [bankOrder, setBankOrder] = useState<{
    orderId: string;
    orderName: string;
    amount: number;
    tokensGranted: number;
    developerAmount: number;
    distributorAmount: number;
  } | null>(null);
  const [depositorName, setDepositorName] = useState('');
  const [accounts, setAccounts] = useState<SettlementAccountsState>({
    dev_bank_name: '',
    dev_account_number: '',
    dev_account_holder: '',
    dist_bank_name: '',
    dist_account_number: '',
    dist_account_holder: '',
    is_locked: false,
  });
  const [editingLockedAccounts, setEditingLockedAccounts] = useState(false);
  const [devAdminKey, setDevAdminKey] = useState('');

  useEffect(() => {
    if (user?.account_type) {
      setAccountType(user.account_type);
    }
  }, [user?.account_type]);

  useEffect(() => {
    if (!open) return;
    fetch('/api/plans')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.plans)) setPlans(data.plans);
        if (Array.isArray(data.topupPacks)) setTopupPacks(data.topupPacks);
        if (data.overageRates) setOverageRates(data.overageRates);
        if (data.mode === 'test' || data.mode === 'mock') setTossMode(data.mode);
      })
      .catch(() => {});

    fetch('/api/deployment/status')
      .then((r) => r.json())
      .then((data) => {
        if (data.accounts) {
          setAccounts(data.accounts);
          setEditingLockedAccounts(false);
        }
        if (typeof data.publicServerUrl === 'string') {
          setPublicServerUrl(data.publicServerUrl);
        }
      })
      .catch(() => {});
  }, [open]);

  const filteredPlans = useMemo(
    () => plans.filter((p) => p.category === accountType),
    [plans, accountType]
  );

  // Keep selectedPlanId valid when switching personal <-> enterprise
  useEffect(() => {
    const isPlanInCategory = filteredPlans.some((p) => p.id === selectedPlanId);
    const isTopup =
      selectedPlanId === 'overage_settlement' ||
      topupPacks.some((t) => t.id === selectedPlanId);
    if (!isPlanInCategory && !isTopup && filteredPlans.length > 0) {
      const rec = filteredPlans.find((p) => p.recommended) || filteredPlans[0];
      setSelectedPlanId(rec.id);
    }
  }, [accountType, filteredPlans, topupPacks, selectedPlanId]);

  if (!open) return null;

  const overageMinutes = user ? Math.ceil((user.overage_seconds ?? 0) / 60) : 0;
  const overageRate = overageRates[accountType] ?? 100;
  const overageAmountKrw =
    overageMinutes > 0 ? Math.max(1000, overageMinutes * overageRate) : 0;

  const selectedButtonPrice = (() => {
    if (selectedPlanId === 'overage_settlement') {
      return Math.max(1000, overageMinutes * overageRate);
    }
    const topup = topupPacks.find((t) => t.id === selectedPlanId);
    if (topup) return topup.priceKrw[accountType];
    const plan = plans.find((p) => p.id === selectedPlanId);
    return plan ? plan.priceKrw : accountType === 'enterprise' ? 99000 : 10000;
  })();

  const handleSwitchAccountType = async (nextType: AccountType) => {
    setAccountType(nextType);
    if (user) {
      try {
        const resp = await fetch('/api/auth/account-type', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accountType: nextType }),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data.user) onAuthSuccess(data.user, orders);
        }
      } catch {
        // ignore network error
      }
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const endpoint = authTab === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        authTab === 'register'
          ? { email, name, phone, password, accountType, referralCode: referralCode.trim() }
          : { email, password };
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data.error || '인증에 실패했습니다.');
        return;
      }
      onAuthSuccess(data.user, data.orders || []);
      onShowToast(
        authTab === 'register'
          ? '회원가입 완료! 요금제를 선택해 토큰을 충전해 주세요.'
          : `${data.user.name}님, 로그인되었습니다.`,
        'success'
      );
      setPassword('');
    } catch {
      setErrorMsg('서버와 통신할 수 없습니다. 로컬 서버(npm run dev)가 실행 중인지 확인해 주세요.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    onAuthSuccess(null, []);
    setMockOrder(null);
    onShowToast('로그아웃되었습니다.', 'info');
  };

  const handleStartPayment = async (overridePlanId?: string) => {
    const targetPlanId = overridePlanId || selectedPlanId;
    setErrorMsg(null);
    setLoading(true);
    try {
      if (paymentMethod === 'bank_split' && (!accounts.dev_account_number || !accounts.dist_account_number)) {
        setErrorMsg('통장입금을 진행하려면 먼저 개발자(20%) 및 배포자(80%) 통장 계좌를 등록해 주세요.');
        return;
      }

      const resp = await fetch('/api/payments/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: targetPlanId, accountType }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data.error || '주문 생성에 실패했습니다.');
        return;
      }

      if (paymentMethod === 'bank_split') {
        const devAmt = data.splitAmount?.developerAmount ?? Math.round(data.amount * 0.2);
        const distAmt = data.splitAmount?.distributorAmount ?? data.amount - devAmt;
        setDepositorName(user?.name || '');
        setBankOrder({
          orderId: data.orderId,
          orderName: data.orderName,
          amount: data.amount,
          tokensGranted: data.tokensGranted ?? 0,
          developerAmount: devAmt,
          distributorAmount: distAmt,
        });
        return;
      }

      if (data.mode === 'test' && data.tossClientKey && window.TossPayments) {
        const tossPayments = window.TossPayments(data.tossClientKey);
        const payment = tossPayments.payment({ customerKey: data.customerKey });
        await payment.requestPayment({
          method: 'CARD',
          amount: {
            currency: 'KRW',
            value: data.amount,
          },
          orderId: data.orderId,
          orderName: data.orderName,
          successUrl: `${window.location.origin}/?paymentStatus=success`,
          failUrl: `${window.location.origin}/?paymentStatus=fail`,
          customerEmail: data.customerEmail,
          customerName: data.customerName,
          ...(data.customerMobilePhone ? { customerMobilePhone: data.customerMobilePhone } : {}),
          card: {
            useEscrow: false,
            flowMode: 'DEFAULT',
            useCardPoint: false,
            useAppCardOnly: false,
          },
        });
      } else {
        setMockOrder({
          orderId: data.orderId,
          orderName: data.orderName,
          amount: data.amount,
          tokensGranted: data.tokensGranted ?? 0,
        });
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : '결제창 호출 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSettlementAccounts = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/settlement/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...accounts,
          devAdminKey: accounts.is_locked ? devAdminKey : undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data.error || '계좌 저장에 실패했습니다.');
        return;
      }
      setAccounts(data.accounts);
      setEditingLockedAccounts(false);
      setDevAdminKey('');
      onShowToast('🔒 개발자(20%) · 배포자(80%) 입금 계좌가 저장 및 고정되었습니다.', 'success');
    } catch {
      setErrorMsg('계좌 저장 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmBankTransfer = async () => {
    if (!bankOrder) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/payments/bank-transfer/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: bankOrder.orderId,
          depositorName,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data.error || '입금 확인 처리에 실패했습니다.');
        return;
      }
      onAuthSuccess(data.user, data.orders || []);
      setBankOrder(null);
      onShowToast(
        `🏦 분할 입금 확인 완료! (개발자 20% ${bankOrder.developerAmount.toLocaleString('ko-KR')}원 / 배포자 80% ${bankOrder.distributorAmount.toLocaleString('ko-KR')}원)`,
        'success'
      );
    } catch {
      setErrorMsg('입금 확인 요청 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmMockPayment = async () => {
    if (!mockOrder) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/payments/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentKey: `mock_toss_${Date.now()}`,
          orderId: mockOrder.orderId,
          amount: mockOrder.amount,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data.error || '결제 승인에 실패했습니다.');
        return;
      }
      onAuthSuccess(data.user, data.orders || []);
      setMockOrder(null);
      onShowToast(
        `${mockOrder.amount.toLocaleString('ko-KR')}원 결제 완료! (${
          mockOrder.tokensGranted > 0
            ? `+${mockOrder.tokensGranted.toLocaleString('ko-KR')} 토큰 지급`
            : '초과 사용시간 정산 완료'
        })`,
        'success'
      );
    } catch {
      setErrorMsg('결제 승인 요청 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-4">
      <div className="w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl glass-panel border border-cyan-400/35 p-4 sm:p-6 shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
              <span>💳</span>
              <span>개인·기업 토큰 결제 & 회원가입</span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {tossMode === 'test'
                ? '토스페이먼츠 테스트 • 1시간 미만 30분당 1토큰 / 1시간 이상 시간당 1토큰'
                : '모의 테스트 결제 • 1시간 미만 30분당 1토큰 / 1시간 이상 시간당 1토큰'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label="닫기"
          >
            ✕
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/50 px-3.5 py-2.5 text-xs text-rose-200 font-semibold">
            ⚠️ {errorMsg}
          </div>
        )}

        {/* Personal vs Enterprise Selector */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-slate-300">결제 구분 설정 (개인용 / 기업용)</div>
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-black/45 border border-white/10">
            <button
              type="button"
              onClick={() => void handleSwitchAccountType('personal')}
              className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                accountType === 'personal'
                  ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/50'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              👤 개인용 (1만원~ · 토큰당 500원)
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchAccountType('enterprise')}
              className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                accountType === 'enterprise'
                  ? 'bg-violet-500/25 text-violet-200 border border-violet-400/50'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              🏢 기업용 (9.9만원~ · 토큰당 400원)
            </button>
          </div>
        </div>

        {/* Section 1: Auth Form or Logged-in Profile */}
        {!user ? (
          <form onSubmit={handleAuthSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-black/40 border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('register');
                  setErrorMsg(null);
                }}
                className={`py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                  authTab === 'register'
                    ? 'bg-blue-500/25 text-blue-200 border border-blue-400/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                회원가입 ({accountType === 'enterprise' ? '기업용' : '개인용'})
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setErrorMsg(null);
                }}
                className={`py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                  authTab === 'login'
                    ? 'bg-blue-500/25 text-blue-200 border border-blue-400/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                기존 회원 로그인
              </button>
            </div>

            {authTab === 'register' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    {accountType === 'enterprise' ? '기업명 / 담당자명' : '이름 (닉네임)'}
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={accountType === 'enterprise' ? '라이프에너지 주식회사' : '홍길동'}
                    className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    전화번호
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="010-1234-5678"
                    className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                이메일 주소
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                비밀번호 (6자 이상)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>

            {authTab === 'register' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  추천인 코드 (선택 · 입력 후 첫 결제 시 +3토큰 보너스)
                </label>
                <input
                  type="text"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                  placeholder="예: LEC1A2B3C"
                  className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-xs text-cyan-200 font-mono-hud placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-extrabold shadow-lg hover:brightness-110 transition cursor-pointer disabled:opacity-50"
            >
              {loading
                ? '처리 중...'
                : authTab === 'register'
                ? '회원가입 후 단계별 토큰 결제 →'
                : '로그인하기'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            {/* User & Token Status Card */}
            <div className="rounded-xl bg-black/45 border border-white/10 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-white">{user.name}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-slate-200">
                      {accountType === 'enterprise' ? '🏢 기업용' : '👤 개인용'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        user.membership_status === 'active'
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                          : 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                      }`}
                    >
                      {user.membership_status === 'active' ? '✅ 정회원' : '⏳ 토큰 충전 대기'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate mt-0.5">
                    {user.email}
                    {user.phone ? ` • ${user.phone}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-1.5 rounded-lg bg-white/10 text-xs font-semibold text-slate-300 hover:text-white shrink-0 cursor-pointer"
                >
                  로그아웃
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-center">
                <div className="rounded-lg bg-cyan-500/10 border border-cyan-400/25 py-1.5 px-2">
                  <div className="text-[10px] text-slate-400">보유 토큰</div>
                  <div className="text-sm font-extrabold text-cyan-300 tabular-nums">
                    🪙 {(user.token_balance ?? 0).toLocaleString('ko-KR')}
                  </div>
                </div>
                <div className="rounded-lg bg-white/5 border border-white/10 py-1.5 px-2">
                  <div className="text-[10px] text-slate-400">추천 성공</div>
                  <div className="text-sm font-bold text-emerald-300 tabular-nums">
                    {user.referral_count ?? 0}명 (+{user.referral_bonus_tokens ?? 0})
                  </div>
                </div>
                <div
                  className={`rounded-lg border py-1.5 px-2 ${
                    overageMinutes > 0
                      ? 'bg-rose-500/15 border-rose-400/40'
                      : 'bg-white/5 border-white/10'
                  }`}
                >
                  <div className="text-[10px] text-slate-400">내 추천코드</div>
                  <div className="text-xs font-extrabold text-white font-mono-hud pt-0.5">
                    {user.referral_code}
                  </div>
                </div>
              </div>
            </div>

            {/* Direct Server Deployment & Member Referral Card */}
            {(() => {
              const canDeploy = Boolean(
                accounts.is_locked && accounts.dev_account_number && accounts.dist_account_number
              );
              const baseUrl = publicServerUrl || window.location.origin;
              const referralDeployUrl = `${baseUrl}/?ref=${encodeURIComponent(user.referral_code)}`;

              return (
                <div className="rounded-xl bg-black/45 border border-cyan-400/30 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-cyan-300">
                      🚀 서버 주소 직접 배포 & 회원 추천
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        canDeploy
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                          : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      }`}
                    >
                      {canDeploy ? '✅ 배포 가능' : '🔒 계좌 등록 필요'}
                    </span>
                  </div>

                  {!canDeploy ? (
                    <div className="text-[11px] text-amber-200/90 space-y-1.5">
                      <p>
                        서버 주소를 직접 배포하려면 먼저 <strong>개발자(20%) · 배포자(80%) 결제 계좌</strong>를 등록해 주세요.
                      </p>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('bank_split')}
                        className="px-3 py-1.5 rounded-lg bg-amber-500/25 border border-amber-400/50 text-[11px] font-bold text-amber-100 cursor-pointer"
                      >
                        🏦 결제 계좌 등록하러 가기
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="text-[11px] text-slate-300">
                        추천 링크로 가입 후 첫 결제 시 <strong>추천인 +5토큰 / 가입자 +3토큰</strong>이 자동 지급됩니다.
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={referralDeployUrl}
                          className="flex-1 rounded-lg bg-black/60 border border-white/15 px-2.5 py-1.5 text-[11px] text-cyan-200 font-mono-hud"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(referralDeployUrl);
                              onShowToast('🚀 서버 배포 · 추천 주소가 복사되었습니다!', 'success');
                            } catch {
                              onShowToast('주소를 직접 선택해 복사해 주세요.', 'info');
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-cyan-500/25 border border-cyan-400/50 text-[11px] font-bold text-cyan-100 shrink-0 cursor-pointer"
                        >
                          주소 복사
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Overage Settlement Alert when tokens exhausted */}
            {user.membership_status === 'active' && (user.token_balance ?? 0) <= 0 && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/50 p-3 space-y-2">
                <div className="text-xs font-extrabold text-rose-200">
                  ⚠️ 보유 토큰이 부족하거나 모두 소진되었습니다!
                </div>
                <p className="text-[11px] text-rose-100/90">
                  1시간 미만은 30분당 1토큰, 1시간 이상은 1시간당 1토큰이 차감됩니다.
                  추가 토큰 1개당 <strong>{overageRate.toLocaleString('ko-KR')}원</strong>
                  ({accountType === 'enterprise' ? '기업용 할인가' : '개인용'})으로 바로 충전해 계속 이용하세요.
                </p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleStartPayment('overage_settlement')}
                  className="w-full py-2 rounded-lg bg-rose-500 text-white text-xs font-extrabold hover:bg-rose-400 transition cursor-pointer"
                >
                  긴급 2토큰 추가 결제하기 ({Math.max(1000, 2 * overageRate).toLocaleString('ko-KR')}원)
                </button>
              </div>
            )}

            {/* Bank Split Checkout Overlay inside Modal */}
            {bankOrder ? (
              <div className="rounded-2xl bg-slate-900/95 border border-emerald-400/50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-300">
                    🏦 무통장 분할 입금 안내 (개발자 20% / 배포자 80%)
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono-hud">{bankOrder.orderId}</span>
                </div>
                <div className="text-xs text-slate-300">
                  상품: <strong className="text-white">{bankOrder.orderName}</strong> (총{' '}
                  <strong className="text-cyan-300">{bankOrder.amount.toLocaleString('ko-KR')}원</strong>)
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-black/50 border border-cyan-400/35 p-3 space-y-1">
                    <div className="text-[11px] font-bold text-cyan-300">
                      👨‍💻 개발자 입금 계좌 (20%)
                    </div>
                    <div className="text-base font-extrabold text-white tabular-nums">
                      {bankOrder.developerAmount.toLocaleString('ko-KR')}원
                    </div>
                    <div className="text-[11px] text-slate-300">
                      {accounts.dev_bank_name} • {accounts.dev_account_number}
                    </div>
                    <div className="text-[11px] text-slate-400">예금주: {accounts.dev_account_holder}</div>
                  </div>

                  <div className="rounded-xl bg-black/50 border border-violet-400/35 p-3 space-y-1">
                    <div className="text-[11px] font-bold text-violet-300">
                      🚀 배포자 입금 계좌 (80%)
                    </div>
                    <div className="text-base font-extrabold text-white tabular-nums">
                      {bankOrder.distributorAmount.toLocaleString('ko-KR')}원
                    </div>
                    <div className="text-[11px] text-slate-300">
                      {accounts.dist_bank_name} • {accounts.dist_account_number}
                    </div>
                    <div className="text-[11px] text-slate-400">예금주: {accounts.dist_account_holder}</div>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    입금자명
                  </label>
                  <input
                    type="text"
                    value={depositorName}
                    onChange={(e) => setDepositorName(e.target.value)}
                    placeholder="입금자 성함"
                    className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBankOrder(null)}
                    className="py-2.5 rounded-xl bg-white/10 text-xs font-bold text-slate-300 cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleConfirmBankTransfer()}
                    className="py-2.5 rounded-xl bg-emerald-600 text-xs font-extrabold text-white hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
                  >
                    {loading ? '확인 중...' : '분할 입금 완료 확인'}
                  </button>
                </div>
              </div>
            ) : mockOrder ? (
              <div className="rounded-2xl bg-slate-900/95 border border-blue-400/50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-blue-300">
                    토스페이먼츠 테스트 결제창 (로컬 모의)
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono-hud">{mockOrder.orderId}</span>
                </div>
                <div className="p-3 rounded-xl bg-black/50 border border-white/10 space-y-1">
                  <div className="text-xs text-slate-400">상품명</div>
                  <div className="text-sm font-bold text-white">{mockOrder.orderName}</div>
                  {mockOrder.tokensGranted > 0 && (
                    <div className="text-xs font-bold text-emerald-300">
                      지급 토큰: +{mockOrder.tokensGranted.toLocaleString('ko-KR')} 토큰
                    </div>
                  )}
                  <div className="text-lg font-extrabold text-cyan-300 tabular-nums pt-1">
                    {mockOrder.amount.toLocaleString('ko-KR')}원 (KRW)
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMockOrder(null)}
                    className="py-2.5 rounded-xl bg-white/10 text-xs font-bold text-slate-300 cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleConfirmMockPayment}
                    className="py-2.5 rounded-xl bg-blue-600 text-xs font-extrabold text-white hover:bg-blue-500 cursor-pointer disabled:opacity-50"
                  >
                    {loading ? '승인 중...' : '테스트 결제 승인하기'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Tiered Token Plans */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-300">
                    {accountType === 'enterprise'
                      ? '🏢 기업용 단계별 토큰 요금제 (추천)'
                      : '👤 개인용 단계별 토큰 요금제 (가입비 1만원~)'}
                  </div>
                  {filteredPlans.map((plan) => {
                    const selected = selectedPlanId === plan.id;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setSelectedPlanId(plan.id)}
                        className={`w-full text-left rounded-xl p-3.5 border transition cursor-pointer ${
                          selected
                            ? 'bg-cyan-500/15 border-cyan-400 shadow-[0_0_18px_rgba(0,242,254,0.15)]'
                            : 'bg-black/35 border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-extrabold text-white">{plan.name}</span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  plan.recommended
                                    ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/50'
                                    : 'bg-white/10 text-slate-300'
                                }`}
                              >
                                {plan.badge}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-1">{plan.summary}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-base font-extrabold text-cyan-300 tabular-nums">
                              {plan.priceKrw.toLocaleString('ko-KR')}원
                            </div>
                            <div className="text-[10px] text-emerald-300 font-bold">
                              🪙 {plan.tokens.toLocaleString('ko-KR')} 토큰
                            </div>
                          </div>
                        </div>
                        <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-slate-300">
                          {plan.features.map((f) => (
                            <li key={f} className="flex items-center gap-1">
                              <span className="text-emerald-400">•</span>
                              <span>{f}</span>
                            </li>
                          ))}
                        </ul>
                      </button>
                    );
                  })}
                </div>

                {/* Usage-based Extra Token Top-ups */}
                {topupPacks.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] font-bold text-slate-300">
                      ⏱️ 토큰 소진 시 추가 토큰 충전 (1토큰당 {overageRate}원 · 30분/1시간 기준)
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {topupPacks.map((pack) => {
                        const selected = selectedPlanId === pack.id;
                        const packPrice = pack.priceKrw[accountType];
                        return (
                          <button
                            key={pack.id}
                            type="button"
                            onClick={() => setSelectedPlanId(pack.id)}
                            className={`rounded-xl p-2.5 border text-center transition cursor-pointer ${
                              selected
                                ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                                : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/25'
                            }`}
                          >
                            <div className="text-xs font-extrabold">+{pack.tokens}토큰</div>
                            <div className="text-[10px] text-cyan-300 font-bold">
                              최대 {pack.tokens}시간
                            </div>
                            <div className="text-[11px] font-bold text-white mt-0.5 tabular-nums">
                              {packPrice.toLocaleString('ko-KR')}원
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Payment Method Selector */}
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] font-bold text-slate-300">결제 방법 선택</div>
                  <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-black/45 border border-white/10">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('toss')}
                      className={`py-2 px-2.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        paymentMethod === 'toss'
                          ? 'bg-blue-500/25 text-blue-200 border border-blue-400/50'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      💳 토스페이먼츠 결제
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('bank_split')}
                      className={`py-2 px-2.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        paymentMethod === 'bank_split'
                          ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      🏦 통장입금 (20% / 80%)
                    </button>
                  </div>
                </div>

                {/* Developer (20%) & Distributor (80%) Bank Account Settings */}
                {paymentMethod === 'bank_split' && (
                  <div className="rounded-xl bg-black/40 border border-emerald-400/30 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-emerald-300">
                        🏦 분할 입금 계좌 설정 (개발자 20% + 배포자 80%)
                      </span>
                      {accounts.is_locked && !editingLockedAccounts && (
                        <button
                          type="button"
                          onClick={() => setEditingLockedAccounts(true)}
                          className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-[10px] font-bold text-amber-200 cursor-pointer"
                        >
                          🔒 고정됨 (개발자 변경)
                        </button>
                      )}
                    </div>

                    {accounts.is_locked && !editingLockedAccounts ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-lg bg-black/45 border border-cyan-400/25 p-2.5">
                          <div className="font-bold text-cyan-300">개발자 계좌 (20%)</div>
                          <div className="text-white font-semibold mt-0.5">
                            {accounts.dev_bank_name} {accounts.dev_account_number}
                          </div>
                          <div className="text-slate-400">예금주: {accounts.dev_account_holder}</div>
                        </div>
                        <div className="rounded-lg bg-black/45 border border-violet-400/25 p-2.5">
                          <div className="font-bold text-violet-300">배포자 계좌 (80%)</div>
                          <div className="text-white font-semibold mt-0.5">
                            {accounts.dist_bank_name} {accounts.dist_account_number}
                          </div>
                          <div className="text-slate-400">예금주: {accounts.dist_account_holder}</div>
                        </div>
                      </div>
                    ) : (
                      <form onSubmit={handleSaveSettlementAccounts} className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="space-y-1.5 rounded-lg bg-black/40 border border-cyan-400/25 p-2.5">
                            <div className="text-[11px] font-bold text-cyan-300">
                              👨‍💻 개발자 통장 계좌 (20%)
                            </div>
                            <input
                              type="text"
                              required
                              placeholder="은행명 (예: 국민은행)"
                              value={accounts.dev_bank_name}
                              onChange={(e) =>
                                setAccounts((a) => ({ ...a, dev_bank_name: e.target.value }))
                              }
                              className="w-full rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                            />
                            <input
                              type="text"
                              required
                              placeholder="계좌번호"
                              value={accounts.dev_account_number}
                              onChange={(e) =>
                                setAccounts((a) => ({ ...a, dev_account_number: e.target.value }))
                              }
                              className="w-full rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                            />
                            <input
                              type="text"
                              required
                              placeholder="예금주"
                              value={accounts.dev_account_holder}
                              onChange={(e) =>
                                setAccounts((a) => ({ ...a, dev_account_holder: e.target.value }))
                              }
                              className="w-full rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>

                          <div className="space-y-1.5 rounded-lg bg-black/40 border border-violet-400/25 p-2.5">
                            <div className="text-[11px] font-bold text-violet-300">
                              🚀 배포자 통장 계좌 (80%)
                            </div>
                            <input
                              type="text"
                              required
                              placeholder="은행명 (예: 신한은행)"
                              value={accounts.dist_bank_name}
                              onChange={(e) =>
                                setAccounts((a) => ({ ...a, dist_bank_name: e.target.value }))
                              }
                              className="w-full rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                            />
                            <input
                              type="text"
                              required
                              placeholder="계좌번호"
                              value={accounts.dist_account_number}
                              onChange={(e) =>
                                setAccounts((a) => ({ ...a, dist_account_number: e.target.value }))
                              }
                              className="w-full rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                            />
                            <input
                              type="text"
                              required
                              placeholder="예금주"
                              value={accounts.dist_account_holder}
                              onChange={(e) =>
                                setAccounts((a) => ({ ...a, dist_account_holder: e.target.value }))
                              }
                              className="w-full rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>
                        </div>

                        {accounts.is_locked && (
                          <div>
                            <label className="block text-[10px] font-bold text-amber-300 mb-1">
                              개발자 전용 변경 키 (.env의 DEV_ADMIN_KEY)
                            </label>
                            <input
                              type="password"
                              required
                              placeholder="개발자 변경 키 입력"
                              value={devAdminKey}
                              onChange={(e) => setDevAdminKey(e.target.value)}
                              className="w-full rounded-lg bg-black/50 border border-amber-400/40 px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>
                        )}

                        <div className="flex gap-2">
                          {accounts.is_locked && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLockedAccounts(false);
                                setDevAdminKey('');
                              }}
                              className="px-3 py-2 rounded-lg bg-white/10 text-xs font-bold text-slate-300 cursor-pointer"
                            >
                              취소
                            </button>
                          )}
                          <button
                            type="submit"
                            disabled={loading}
                            className="flex-1 py-2 rounded-lg bg-emerald-600 text-xs font-extrabold text-white hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
                          >
                            {accounts.is_locked
                              ? '개발자 권한으로 계좌 변경 저장'
                              : '계좌 1회 등록 및 고정하기'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleStartPayment()}
                  className={`w-full py-3.5 rounded-xl text-white text-sm font-extrabold shadow-lg hover:brightness-110 transition cursor-pointer disabled:opacity-50 ${
                    paymentMethod === 'bank_split'
                      ? 'bg-gradient-to-r from-emerald-600 to-teal-500'
                      : 'bg-gradient-to-r from-[#0064FF] to-cyan-500'
                  }`}
                >
                  {loading
                    ? '결제창 준비 중...'
                    : paymentMethod === 'bank_split'
                    ? `통장입금 ${selectedButtonPrice.toLocaleString('ko-KR')}원 (개발자 20% / 배포자 80%) 진행`
                    : `토스페이먼츠로 ${selectedButtonPrice.toLocaleString('ko-KR')}원 결제하기`}
                </button>
              </>
            )}

            {/* Recent Orders */}
            {orders.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="text-xs font-bold text-slate-300">최근 결제 · 토큰 지급 내역</div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {orders.map((ord) => (
                    <div
                      key={ord.order_id}
                      className="rounded-lg bg-black/40 border border-white/10 px-3 py-2 flex items-center justify-between text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">{ord.order_name}</div>
                        <div className="text-slate-400 font-mono-hud">
                          {ord.order_id}
                          {ord.tokens_granted > 0 ? ` • +${ord.tokens_granted}토큰` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold text-cyan-300 tabular-nums">
                          {ord.amount.toLocaleString('ko-KR')}원
                        </div>
                        <div
                          className={
                            ord.status === 'PAID' ? 'text-emerald-400 font-bold' : 'text-amber-300'
                          }
                        >
                          {ord.status === 'PAID' ? '결제 완료' : ord.status}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
