export const SEOUL_DISTRICTS: readonly { code: string; en: string; ko: string }[] = [
  ['Jongno-gu', '종로구'],
  ['Jung-gu', '중구'],
  ['Yongsan-gu', '용산구'],
  ['Seongdong-gu', '성동구'],
  ['Gwangjin-gu', '광진구'],
  ['Dongdaemun-gu', '동대문구'],
  ['Jungnang-gu', '중랑구'],
  ['Seongbuk-gu', '성북구'],
  ['Gangbuk-gu', '강북구'],
  ['Dobong-gu', '도봉구'],
  ['Nowon-gu', '노원구'],
  ['Eunpyeong-gu', '은평구'],
  ['Seodaemun-gu', '서대문구'],
  ['Mapo-gu', '마포구'],
  ['Yangcheon-gu', '양천구'],
  ['Gangseo-gu', '강서구'],
  ['Guro-gu', '구로구'],
  ['Geumcheon-gu', '금천구'],
  ['Yeongdeungpo-gu', '영등포구'],
  ['Dongjak-gu', '동작구'],
  ['Gwanak-gu', '관악구'],
  ['Seocho-gu', '서초구'],
  ['Gangnam-gu', '강남구'],
  ['Songpa-gu', '송파구'],
  ['Gangdong-gu', '강동구'],
].map(([en, ko]) => ({ code: en as string, en: en as string, ko: ko as string }));

export function isSeoulDistrict(code: string): boolean {
  return SEOUL_DISTRICTS.some((d) => d.code === code);
}
