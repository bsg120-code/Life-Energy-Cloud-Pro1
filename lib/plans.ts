export type AccountType = 'personal' | 'enterprise';

export type PlanId =
  | 'personal_basic'
  | 'personal_pro'
  | 'personal_master'
  | 'enterprise_starter'
  | 'enterprise_business'
  | 'enterprise_scale'
  | 'overage_settlement'
  | 'time_pack_30m'
  | 'time_pack_60m'
  | 'time_pack_180m';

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

export const OVERAGE_RATE_KRW_PER_MIN: Record<AccountType, number> = {
  personal: 100, // 개인용 토큰 소진 후 분당 100원
  enterprise: 80, // 기업용 토큰 소진 후 분당 80원 (20% 할인)
};

export const PRICING_PLANS: Record<
  Exclude<PlanId, 'overage_settlement' | 'time_pack_30m' | 'time_pack_60m' | 'time_pack_180m'>,
  PricingPlan
> = {
  personal_basic: {
    id: 'personal_basic',
    category: 'personal',
    name: '개인 베이직 (입회비)',
    badge: '필수 가입비 · 100토큰',
    priceKrw: 10000,
    tokens: 100,
    billingLabel: '10,000원 (100분 상당)',
    summary: '회원가입비 1만원으로 정회원 활성화 및 기본 100토큰(100분)을 지급합니다.',
    features: [
      '100 토큰 지급 (1분 = 1토큰)',
      '7종 에너지 타이머 & 실시간 파형',
      '토큰 소진 후 분당 100원 추가 결제',
    ],
  },
  personal_pro: {
    id: 'personal_pro',
    category: 'personal',
    name: '개인 프로 스타터',
    badge: '개인 추천 · 350토큰',
    priceKrw: 29000,
    tokens: 350,
    billingLabel: '29,000원 (350분 · 보너스 포함)',
    summary: '가입비 + 프로 이용권 통합 패키지로 350토큰(약 5.8시간)을 제공합니다.',
    features: [
      '350 토큰 지급 (토큰당 약 83원)',
      'Gemini AI 코치 & 양자 수신 세션',
      '토큰 소진 후 분당 100원 추가 결제',
    ],
    recommended: true,
  },
  personal_master: {
    id: 'personal_master',
    category: 'personal',
    name: '개인 마스터 연간권',
    badge: '가입비 면제 · 2,000토큰',
    priceKrw: 149000,
    tokens: 2000,
    billingLabel: '149,000원 (2,000분 · 약 33시간)',
    summary: '장기 사용자를 위한 대용량 토큰팩으로 가입비 1만원 면제 혜택이 적용됩니다.',
    features: [
      '2,000 토큰 지급 (토큰당 약 74원)',
      '가입비 10,000원 전액 면제',
      '우선 기능 업데이트 & 클라우드 기록',
    ],
  },
  enterprise_starter: {
    id: 'enterprise_starter',
    category: 'enterprise',
    name: '기업 스타터 (1~5인 팀)',
    badge: '소규모 팀 · 1,500토큰',
    priceKrw: 99000,
    tokens: 1500,
    billingLabel: '99,000원 (1,500분 · 25시간)',
    summary: '소규모 웰니스 센터·스튜디오·팀 도입에 적합한 기업용 시작 플랜입니다.',
    features: [
      '1,500 토큰 지급 (토큰당 66원)',
      '기업 전용 초과 단가 (분당 80원)',
      '세금계산서·지출증빙용 영수증 지원',
    ],
  },
  enterprise_business: {
    id: 'enterprise_business',
    category: 'enterprise',
    name: '기업 비즈니스 (추천)',
    badge: '기업 추천 · 5,000토큰',
    priceKrw: 290000,
    tokens: 5000,
    billingLabel: '290,000원 (5,000분 · 83시간)',
    summary: '다수 고객·직원이 상시 가동하는 매장 및 기업용 주력 토큰 패키지입니다.',
    features: [
      '5,000 토큰 지급 (토큰당 58원 · 42% 할인)',
      'AI 코치·상세 리포트 무제한 연동',
      '토큰 소진 후 기업 할인가 분당 80원',
    ],
    recommended: true,
  },
  enterprise_scale: {
    id: 'enterprise_scale',
    category: 'enterprise',
    name: '기업 엔터프라이즈',
    badge: '대용량 · 15,000토큰',
    priceKrw: 790000,
    tokens: 15000,
    billingLabel: '790,000원 (15,000분 · 250시간)',
    summary: '대형 센터·법인·지점 통합 운영을 위한 최고 효율 대용량 토큰 플랜입니다.',
    features: [
      '15,000 토큰 지급 (토큰당 약 52원)',
      '기업 전용 초과 단가 (분당 80원)',
      '전담 기술 지원 및 커스텀 설정',
    ],
  },
};

export interface TimeTopupPack {
  id: 'time_pack_30m' | 'time_pack_60m' | 'time_pack_180m';
  name: string;
  minutes: number;
  tokens: number;
  priceKrw: Record<AccountType, number>;
}

export const TIME_TOPUP_PACKS: TimeTopupPack[] = [
  {
    id: 'time_pack_30m',
    name: '추가 사용시간 30분 충전 (30토큰)',
    minutes: 30,
    tokens: 30,
    priceKrw: { personal: 3000, enterprise: 2400 },
  },
  {
    id: 'time_pack_60m',
    name: '추가 사용시간 60분 충전 (60토큰)',
    minutes: 60,
    tokens: 60,
    priceKrw: { personal: 6000, enterprise: 4800 },
  },
  {
    id: 'time_pack_180m',
    name: '추가 사용시간 180분 충전 (180토큰)',
    minutes: 180,
    tokens: 180,
    priceKrw: { personal: 15000, enterprise: 12000 },
  },
];

export const PRICING_PLAN_LIST: PricingPlan[] = Object.values(PRICING_PLANS);
