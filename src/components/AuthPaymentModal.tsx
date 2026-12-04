import React, { useEffect, useState } from 'react';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  phone: string | null;
  membership_status: 'pending' | 'active';
  plan_id: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface OrderRecord {
  order_id: string;
  plan_id: string;
  order_name: string;
  amount: number;
  currency: string;
  status: 'READY' | 'PAID' | 'FAILED';
  method: string | null;
  receipt_url: string | null;
  approved_at: string | null;
  created_at: string;
}

export interface PlanItem {
  id: 'signup' | 'pro_monthly' | 'master_annual';
  name: string;
  badge: string;
  priceKrw: number;
  billingLabel: string;
  summary: string;
  features: string[];
  recommended?: boolean;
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
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<PlanItem['id']>('signup');
  const [tossMode, setTossMode] = useState<'test' | 'mock'>('mock');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mockOrder, setMockOrder] = useState<{
    orderId: string;
    orderName: string;
    amount: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    fetch('/api/plans')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.plans)) setPlans(data.plans);
        if (data.mode === 'test' || data.mode === 'mock') setTossMode(data.mode);
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const endpoint = authTab === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        authTab === 'register' ? { email, name, phone, password } : { email, password };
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
          ? '회원가입 완료! 이제 가입비(1만원) 또는 요금제를 결제해 주세요.'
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

  const handleStartPayment = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/payments/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: selectedPlanId }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data.error || '주문 생성에 실패했습니다.');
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
        // Test key not configured yet -> open built-in mock KRW checkout dialog
        setMockOrder({
          orderId: data.orderId,
          orderName: data.orderName,
          amount: data.amount,
        });
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : '결제창 호출 중 오류가 발생했습니다.');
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
        `${mockOrder.amount.toLocaleString('ko-KR')}원 원화 결제가 완료되어 정회원으로 활성화되었습니다!`,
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
              <span>회원가입 & 토스페이먼츠 원화 결제</span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {tossMode === 'test'
                ? '토스페이먼츠 테스트 모드 (실제 청구 없음)'
                : '모의 테스트 결제 모드 (.env에 test_ck_ / test_sk_ 설정 시 실제 토스창 연동)'}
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
                    ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                회원가입 (가입비 1만원)
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setErrorMsg(null);
                }}
                className={`py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                  authTab === 'login'
                    ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40'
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
                    이름 (닉네임)
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="홍길동"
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

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-extrabold shadow-lg hover:brightness-110 transition cursor-pointer disabled:opacity-50"
            >
              {loading
                ? '처리 중...'
                : authTab === 'register'
                ? '회원가입 후 원화 결제 진행 →'
                : '로그인하기'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            {/* User Status Card */}
            <div className="rounded-xl bg-black/45 border border-white/10 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-white">{user.name}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      user.membership_status === 'active'
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                        : 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                    }`}
                  >
                    {user.membership_status === 'active' ? '✅ 정회원 활성화' : '⏳ 가입비 결제 대기'}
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

            {/* Mock Checkout Overlay inside Modal */}
            {mockOrder ? (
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
                {/* Pricing Plans */}
                <div className="space-y-2.5">
                  <div className="text-xs font-bold text-slate-300">
                    요금제 선택 (원화 KRW 결제 · 서버 금액 검증)
                  </div>
                  {plans.map((plan) => {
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
                            <div className="text-[10px] text-slate-400">{plan.billingLabel}</div>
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

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleStartPayment}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#0064FF] to-cyan-500 text-white text-sm font-extrabold shadow-lg hover:brightness-110 transition cursor-pointer disabled:opacity-50"
                >
                  {loading
                    ? '결제창 준비 중...'
                    : `토스페이먼츠로 ${(
                        plans.find((p) => p.id === selectedPlanId)?.priceKrw ?? 10000
                      ).toLocaleString('ko-KR')}원 결제하기`}
                </button>
              </>
            )}

            {/* Recent Orders */}
            {orders.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="text-xs font-bold text-slate-300">최근 결제 내역</div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {orders.map((ord) => (
                    <div
                      key={ord.order_id}
                      className="rounded-lg bg-black/40 border border-white/10 px-3 py-2 flex items-center justify-between text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">{ord.order_name}</div>
                        <div className="text-slate-400 font-mono-hud">{ord.order_id}</div>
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
