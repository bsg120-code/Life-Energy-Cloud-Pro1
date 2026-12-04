export type PlanId = 'signup' | 'pro_monthly' | 'master_annual';

export interface PricingPlan {
  id: PlanId;
  name: string;
  badge: string;
  priceKrw: number;
  billingLabel: string;
  summary: string;
  features: string[];
  recommended?: boolean;
}

export const PRICING_PLANS: Record<PlanId, PricingPlan> = {
  signup: {
    id: 'signup',
    name: '회원가입 기본 멤버십',
    badge: '필수 입회비',
    priceKrw: 10000,
    billingLabel: '최초 1회 10,000원',
    summary: '회원가입비 1만원으로 Life Energy Cloud 정식 계정을 활성화합니다.',
    features: [
      '7종 에너지 공급원 독점 타이머 전체 이용',
      '실시간 듀얼 파형 & 고주파 간섭계',
      '6중 백그라운드 유지 시스템',
      '네트워크 노드 & 에너지 선물 기능',
    ],
  },
  pro_monthly: {
    id: 'pro_monthly',
    name: 'Pro 첫 달 스타터 패키지',
    badge: '추천 · 가입비 포함',
    priceKrw: 29000,
    billingLabel: '가입비 10,000원 + 월 19,000원',
    summary: '회원가입비(1만원)와 Pro 월간 이용권(1.9만원)을 한 번에 시작하는 추천 플랜입니다.',
    features: [
      '기본 멤버십 전체 기능 포함',
      'Gemini AI 에너지 코치 무제한 상담',
      '양자 수신 세션 & 시간대별 통계 리포트',
      '이후 월 19,000원 갱신 권장',
    ],
    recommended: true,
  },
  master_annual: {
    id: 'master_annual',
    name: 'Master 연간 이용권',
    badge: '가입비 1만원 면제',
    priceKrw: 149000,
    billingLabel: '연 149,000원 (월 약 12,400원)',
    summary: '장기 사용자를 위한 1년 통합권으로 회원가입비 1만원 면제 혜택이 적용됩니다.',
    features: [
      '가입비 10,000원 전액 면제',
      'Pro 전체 기능 12개월 무제한 이용',
      '월간 대비 약 35% 비용 절감',
      '우선 기능 업데이트 및 클라우드 백업',
    ],
  },
};

export const PRICING_PLAN_LIST: PricingPlan[] = [
  PRICING_PLANS.signup,
  PRICING_PLANS.pro_monthly,
  PRICING_PLANS.master_annual,
];
