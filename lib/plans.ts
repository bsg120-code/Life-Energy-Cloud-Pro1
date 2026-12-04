export type AccountType = 'personal' | 'enterprise';

export type PlanId =
  | 'personal_basic'
  | 'personal_pro'
  | 'personal_master'
  | 'enterprise_starter'
  | 'enterprise_business'
  | 'enterprise_scale'
  | 'overage_settlement'
  | 'token_pack_10'
  | 'token_pack_30'
  | 'token_pack_100';

export interface PricingPlan {
  id: PlanId;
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

/**
 * 타이머 설정 시간에 따른 필요 토큰 계산:
 * - 1시간 미만(< 3600초): 30분당 1토큰 (올림, 최소 1토큰)
 * - 1시간 이상(>= 3600초): 1시간당 1토큰 (올림)
 */
export function calculateRequiredTokens(durationSeconds: number, isContinuous = false): number {
  if (isContinuous) return 1;
  const sec = Math.max(1, Math.floor(durationSeconds));
  if (sec < 3600) {
    return Math.max(1, Math.ceil(sec / 1800));
  }
  return Math.ceil(sec / 3600);
}

export const OVERAGE_TOKEN_PRICE_KRW: Record<AccountType, number> = {
  personal: 500, // 개인용 토큰 소진 시 추가 1토큰당 500원
  enterprise: 400, // 기업용 토큰 소진 시 추가 1토큰당 400원 (20% 할인)
};

export const PRICING_PLANS: Record<
  Exclude<PlanId, 'overage_settlement' | 'token_pack_10' | 'token_pack_30' | 'token_pack_100'>,
  PricingPlan
> = {
  personal_basic: {
    id: 'personal_basic',
    category: 'personal',
    name: '개인 베이직 (입회비)',
    badge: '필수 가입비 · 20토큰',
    priceKrw: 10000,
    tokens: 20,
    billingLabel: '10,000원 (토큰당 500원)',
    summary: '회원가입비 1만원으로 정회원 활성화 및 20토큰을 지급합니다.',
    features: [
      '20 토큰 지급 (30분 미만 1토큰 / 1시간당 1토큰)',
      '7종 에너지 타이머 & 실시간 파형',
      '토큰 소진 후 추가 1토큰당 500원',
    ],
  },
  personal_pro: {
    id: 'personal_pro',
    category: 'personal',
    name: '개인 프로 스타터',
    badge: '개인 추천 · 70토큰',
    priceKrw: 29000,
    tokens: 70,
    billingLabel: '29,000원 (토큰당 약 414원)',
    summary: '가입비 + 프로 이용권 패키지로 70토큰(보너스 포함)을 제공합니다.',
    features: [
      '70 토큰 지급 (최대 70시간 상당)',
      'Gemini AI 코치 & 양자 수신 세션',
      '토큰 소진 후 추가 1토큰당 500원',
    ],
    recommended: true,
  },
  personal_master: {
    id: 'personal_master',
    category: 'personal',
    name: '개인 마스터 연간권',
    badge: '가입비 면제 · 400토큰',
    priceKrw: 149000,
    tokens: 400,
    billingLabel: '149,000원 (토큰당 약 372원)',
    summary: '장기 사용자를 위한 대용량 토큰팩으로 가입비 1만원 면제 혜택이 적용됩니다.',
    features: [
      '400 토큰 지급 (최대 400시간 상당)',
      '가입비 10,000원 전액 면제',
      '우선 기능 업데이트 & 클라우드 기록',
    ],
  },
  enterprise_starter: {
    id: 'enterprise_starter',
    category: 'enterprise',
    name: '기업 스타터 (1~5인 팀)',
    badge: '소규모 팀 · 300토큰',
    priceKrw: 99000,
    tokens: 300,
    billingLabel: '99,000원 (토큰당 330원)',
    summary: '소규모 웰니스 센터·스튜디오·팀 도입에 적합한 기업용 시작 플랜입니다.',
    features: [
      '300 토큰 지급 (토큰당 330원)',
      '기업 전용 추가 단가 (토큰당 400원)',
      '세금계산서·지출증빙용 영수증 지원',
    ],
  },
  enterprise_business: {
    id: 'enterprise_business',
    category: 'enterprise',
    name: '기업 비즈니스 (추천)',
    badge: '기업 추천 · 1,000토큰',
    priceKrw: 290000,
    tokens: 1000,
    billingLabel: '290,000원 (토큰당 290원)',
    summary: '다수 고객·직원이 상시 가동하는 매장 및 기업용 주력 토큰 패키지입니다.',
    features: [
      '1,000 토큰 지급 (토큰당 290원 · 42% 할인)',
      'AI 코치·상세 리포트 무제한 연동',
      '토큰 소진 후 기업 할인가 토큰당 400원',
    ],
    recommended: true,
  },
  enterprise_scale: {
    id: 'enterprise_scale',
    category: 'enterprise',
    name: '기업 엔터프라이즈',
    badge: '대용량 · 3,000토큰',
    priceKrw: 790000,
    tokens: 3000,
    billingLabel: '790,000원 (토큰당 약 263원)',
    summary: '대형 센터·법인·지점 통합 운영을 위한 최고 효율 대용량 토큰 플랜입니다.',
    features: [
      '3,000 토큰 지급 (토큰당 약 263원)',
      '기업 전용 추가 단가 (토큰당 400원)',
      '전담 기술 지원 및 커스텀 설정',
    ],
  },
};

export interface TokenTopupPack {
  id: 'token_pack_10' | 'token_pack_30' | 'token_pack_100';
  name: string;
  tokens: number;
  priceKrw: Record<AccountType, number>;
}

export const TOKEN_TOPUP_PACKS: TokenTopupPack[] = [
  {
    id: 'token_pack_10',
    name: '추가 토큰 10개 충전',
    tokens: 10,
    priceKrw: { personal: 5000, enterprise: 4000 },
  },
  {
    id: 'token_pack_30',
    name: '추가 토큰 30개 충전',
    tokens: 30,
    priceKrw: { personal: 13500, enterprise: 10800 },
  },
  {
    id: 'token_pack_100',
    name: '추가 토큰 100개 충전',
    tokens: 100,
    priceKrw: { personal: 40000, enterprise: 32000 },
  },
];

export const PRICING_PLAN_LIST: PricingPlan[] = Object.values(PRICING_PLANS);
