import React, { useState } from 'react';

interface SettlementAccountsState {
  dev_bank_name: string;
  dev_account_number: string;
  dev_account_holder: string;
  dist_bank_name: string;
  dist_account_number: string;
  dist_account_holder: string;
  is_locked: boolean;
}

interface LedgerEntry {
  id: number;
  order_id: string;
  total_amount: number;
  dev_amount: number;
  dist_amount: number;
  dev_account_snapshot: string;
  dist_account_snapshot: string;
  created_at: string;
}

interface AdminSettlementModalProps {
  open: boolean;
  onClose: () => void;
  onShowToast: (message: string, tone?: 'success' | 'warning' | 'info') => void;
}

export const AdminSettlementModal: React.FC<AdminSettlementModalProps> = ({
  open,
  onClose,
  onShowToast,
}) => {
  const [devAdminKey, setDevAdminKey] = useState('');
  const [authenticated, setAuthenticated] = useState(false);
  const [accounts, setAccounts] = useState<SettlementAccountsState>({
    dev_bank_name: '',
    dev_account_number: '',
    dev_account_holder: '',
    dist_bank_name: '',
    dist_account_number: '',
    dist_account_holder: '',
    is_locked: false,
  });
  const [editingLocked, setEditingLocked] = useState(false);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [summary, setSummary] = useState({ totalSales: 0, totalDev20: 0, totalDist80: 0 });
  const [canDeploy, setCanDeploy] = useState(false);
  const [publicServerUrl, setPublicServerUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/admin/settlement/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ devAdminKey }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data.error || '개발자 인증에 실패했습니다.');
        return;
      }
      setAuthenticated(true);
      setAccounts(data.accounts);
      setLedger(data.ledger || []);
      setSummary(data.summary || { totalSales: 0, totalDev20: 0, totalDist80: 0 });
      setCanDeploy(Boolean(data.canDeploy));
      setPublicServerUrl(data.publicServerUrl || '');
      setEditingLocked(false);
    } catch {
      setErrorMsg('서버와 통신할 수 없습니다.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAccounts = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/admin/settlement/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...accounts,
          devAdminKey,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data.error || '계좌 저장에 실패했습니다.');
        return;
      }
      setAccounts(data.accounts);
      setCanDeploy(Boolean(data.canDeploy));
      setEditingLocked(false);
      onShowToast(
        '🔒 개발자(20%) · 배포자(80%) 정산 계좌가 등록 및 고정되었습니다. 이제 서버 주소를 배포할 수 있습니다!',
        'success'
      );
    } catch {
      setErrorMsg('계좌 저장 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const deployUrl = publicServerUrl || window.location.origin;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-4">
      <div className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl glass-panel border border-amber-400/40 p-4 sm:p-6 shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
              <span>🛠️</span>
              <span>개발자 · 배포자 전용 정산 계좌 및 배포 관리</span>
            </h2>
            <p className="text-[11px] text-amber-200/80 mt-0.5">
              이 화면과 계좌 정보는 일반 회원에게 절대 노출되지 않습니다. (회원 결제 시 20% / 80% 자동 분해 정산)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/50 px-3.5 py-2.5 text-xs text-rose-200 font-semibold">
            ⚠️ {errorMsg}
          </div>
        )}

        {!authenticated ? (
          <form onSubmit={handleAdminLogin} className="space-y-3">
            <div className="rounded-xl bg-black/45 border border-white/10 p-3.5 text-xs text-slate-300 space-y-1">
              <div className="font-bold text-amber-300">🔐 개발자 인증 필요</div>
              <p>
                개발자 입금 계좌(20%)와 배포자 입금 계좌(80%) 등록·변경 및 자동 분배 정산 내역은 개발자 전용 키(<code>.env</code>의 <code>DEV_ADMIN_KEY</code>)를 입력해야 열람할 수 있습니다.
              </p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                개발자 전용 키 (DEV_ADMIN_KEY)
              </label>
              <input
                type="password"
                required
                value={devAdminKey}
                onChange={(e) => setDevAdminKey(e.target.value)}
                placeholder="개발자 전용 키 입력 (기본 테스트 키: dev-admin-2026)"
                className="w-full rounded-xl bg-black/50 border border-amber-400/40 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-amber-300"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 text-sm font-extrabold shadow-lg hover:brightness-110 transition cursor-pointer"
            >
              {loading ? '확인 중...' : '개발자 인증하고 정산 계좌 관리 열기'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            {/* Account Registration / Locked View */}
            <div className="rounded-xl bg-black/45 border border-white/10 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-emerald-300">
                  🏦 정산 입금 통장 계좌 (회원 결제 시 자동 20% / 80% 분해)
                </span>
                {accounts.is_locked && !editingLocked && (
                  <button
                    type="button"
                    onClick={() => setEditingLocked(true)}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-[10px] font-bold text-amber-200 cursor-pointer"
                  >
                    🔒 고정됨 (개발자 직접 변경)
                  </button>
                )}
              </div>

              {accounts.is_locked && !editingLocked ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-black/50 border border-cyan-400/30 p-3">
                    <div className="text-[11px] font-bold text-cyan-300">👨‍💻 개발자 입금 통장 (20%)</div>
                    <div className="text-white font-bold mt-1">
                      {accounts.dev_bank_name} • {accounts.dev_account_number}
                    </div>
                    <div className="text-[11px] text-slate-400">예금주: {accounts.dev_account_holder}</div>
                  </div>
                  <div className="rounded-xl bg-black/50 border border-violet-400/30 p-3">
                    <div className="text-[11px] font-bold text-violet-300">🚀 배포자 입금 통장 (80%)</div>
                    <div className="text-white font-bold mt-1">
                      {accounts.dist_bank_name} • {accounts.dist_account_number}
                    </div>
                    <div className="text-[11px] text-slate-400">예금주: {accounts.dist_account_holder}</div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSaveAccounts} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-2 rounded-xl bg-black/45 border border-cyan-400/30 p-3">
                      <div className="text-xs font-bold text-cyan-300">👨‍💻 개발자 입금통장 (20%)</div>
                      <input
                        type="text"
                        required
                        placeholder="은행명 (예: 국민은행)"
                        value={accounts.dev_bank_name}
                        onChange={(e) => setAccounts((a) => ({ ...a, dev_bank_name: e.target.value }))}
                        className="w-full rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-xs text-white"
                      />
                      <input
                        type="text"
                        required
                        placeholder="계좌번호"
                        value={accounts.dev_account_number}
                        onChange={(e) => setAccounts((a) => ({ ...a, dev_account_number: e.target.value }))}
                        className="w-full rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-xs text-white"
                      />
                      <input
                        type="text"
                        required
                        placeholder="예금주"
                        value={accounts.dev_account_holder}
                        onChange={(e) => setAccounts((a) => ({ ...a, dev_account_holder: e.target.value }))}
                        className="w-full rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-xs text-white"
                      />
                    </div>

                    <div className="space-y-2 rounded-xl bg-black/45 border border-violet-400/30 p-3">
                      <div className="text-xs font-bold text-violet-300">🚀 배포자 입금통장 (80%)</div>
                      <input
                        type="text"
                        required
                        placeholder="은행명 (예: 신한은행)"
                        value={accounts.dist_bank_name}
                        onChange={(e) => setAccounts((a) => ({ ...a, dist_bank_name: e.target.value }))}
                        className="w-full rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-xs text-white"
                      />
                      <input
                        type="text"
                        required
                        placeholder="계좌번호"
                        value={accounts.dist_account_number}
                        onChange={(e) => setAccounts((a) => ({ ...a, dist_account_number: e.target.value }))}
                        className="w-full rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-xs text-white"
                      />
                      <input
                        type="text"
                        required
                        placeholder="예금주"
                        value={accounts.dist_account_holder}
                        onChange={(e) => setAccounts((a) => ({ ...a, dist_account_holder: e.target.value }))}
                        className="w-full rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div className="flex gap-2">
                    {accounts.is_locked && (
                      <button
                        type="button"
                        onClick={() => setEditingLocked(false)}
                        className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold text-slate-300 cursor-pointer"
                      >
                        취소
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-xs font-extrabold text-white hover:bg-emerald-500 cursor-pointer"
                    >
                      {accounts.is_locked
                        ? '개발자 권한으로 계좌 변경 저장'
                        : '계좌 1회 등록 및 고정하기 (배포 활성화)'}
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Direct Server Deployment Box */}
            <div className="rounded-xl bg-black/45 border border-cyan-400/30 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-cyan-300">🚀 서버 주소 직접 배포</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    canDeploy
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                  }`}
                >
                  {canDeploy ? '✅ 배포 가능' : '🔒 계좌 등록 후 배포 가능'}
                </span>
              </div>
              {canDeploy ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={deployUrl}
                    className="flex-1 rounded-lg bg-black/60 border border-white/15 px-2.5 py-1.5 text-xs text-cyan-200 font-mono-hud"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(deployUrl);
                      onShowToast('🚀 서버 배포 주소가 복사되었습니다!', 'success');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/25 border border-cyan-400/50 text-xs font-bold text-cyan-100 cursor-pointer"
                  >
                    주소 복사
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-amber-200/90">
                  개발자(20%)·배포자(80%) 통장 계좌를 먼저 등록·고정해야 회원들에게 서버 주소를 배포할 수 있습니다.
                </p>
              )}
            </div>

            {/* Automatic 20% / 80% Split Ledger */}
            <div className="rounded-xl bg-black/45 border border-white/10 p-3.5 space-y-2.5">
              <div className="text-xs font-extrabold text-white">
                📊 자동 20% / 80% 분배 정산 장부
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-white/5 border border-white/10 p-2">
                  <div className="text-[10px] text-slate-400">총 결제 누적</div>
                  <div className="text-sm font-extrabold text-white tabular-nums">
                    {summary.totalSales.toLocaleString('ko-KR')}원
                  </div>
                </div>
                <div className="rounded-lg bg-cyan-500/10 border border-cyan-400/30 p-2">
                  <div className="text-[10px] text-cyan-300">개발자 정산 (20%)</div>
                  <div className="text-sm font-extrabold text-cyan-200 tabular-nums">
                    {summary.totalDev20.toLocaleString('ko-KR')}원
                  </div>
                </div>
                <div className="rounded-lg bg-violet-500/10 border border-violet-400/30 p-2">
                  <div className="text-[10px] text-violet-300">배포자 정산 (80%)</div>
                  <div className="text-sm font-extrabold text-violet-200 tabular-nums">
                    {summary.totalDist80.toLocaleString('ko-KR')}원
                  </div>
                </div>
              </div>

              {ledger.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
                  {ledger.map((row) => (
                    <div
                      key={row.id}
                      className="rounded-lg bg-black/50 border border-white/10 px-3 py-2 flex items-center justify-between text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono-hud text-slate-200">{row.order_id}</div>
                        <div className="text-[10px] text-slate-400 truncate">
                          개발자: {row.dev_account_snapshot} • 배포자: {row.dist_account_snapshot}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold text-white tabular-nums">
                          {row.total_amount.toLocaleString('ko-KR')}원
                        </div>
                        <div className="text-[10px] text-cyan-300 tabular-nums">
                          {row.dev_amount.toLocaleString('ko-KR')} / {row.dist_amount.toLocaleString('ko-KR')}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
