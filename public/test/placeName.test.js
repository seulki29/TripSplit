import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { businessName } from '../placeName.js';

describe('businessName', () => {
  // 사용자가 실제로 겪은 두 형태. 어느 쪽으로 적어도 같은 이름이 나와야 한다.
  test('주소가 뒤에 붙은 형태에서 상호명을 뽑는다', () => {
    assert.equal(businessName('소고기 마을 경기도 광주시 140-2'), '소고기 마을');
  });

  test('주소가 앞에 붙은 형태에서 상호명을 뽑는다', () => {
    assert.equal(businessName('경기도 광주시 140-2 소고기 마을'), '소고기 마을');
  });

  test('앞뒤 양쪽에 주소가 붙어도 가운데 이름만 남긴다', () => {
    assert.equal(businessName('경기도 광주시 소고기 마을 140-2 2층'), '소고기 마을');
  });

  test('행정구역 전 단계가 다 적힌 주소도 걷어낸다', () => {
    assert.equal(
      businessName('경기도 광주시 곤지암읍 무갑리 140-2 소고기마을'),
      '소고기마을',
    );
    assert.equal(
      businessName('스타벅스 서울 강남구 테헤란로 152'),
      '스타벅스',
    );
  });

  test('상호명만 적힌 값은 그대로 둔다', () => {
    assert.equal(businessName('소고기 마을'), '소고기 마을');
    assert.equal(businessName('성산일출봉'), '성산일출봉');
  });

  // 이름이 남지 않으면 빈 라벨이 되는 것보다 잘린 주소가 낫다.
  test('주소만 적힌 값은 원문을 유지한다', () => {
    assert.equal(businessName('경기도 광주시'), '경기도 광주시');
    assert.equal(businessName('제주특별자치도 서귀포시 성산읍 일출로 284-12'), '제주특별자치도 서귀포시 성산읍 일출로 284-12');
  });

  test('URL은 손대지 않는다', () => {
    const url = 'https://map.kakao.com/?q=%EC%86%8C%EA%B3%A0%EA%B8%B0';
    assert.equal(businessName(url), url);
  });

  test('빈 값과 null을 견딘다', () => {
    assert.equal(businessName(''), '');
    assert.equal(businessName('   '), '');
    assert.equal(businessName(null), '');
    assert.equal(businessName(undefined), '');
  });

  test('쉼표로 구분한 주소도 걷어낸다', () => {
    assert.equal(businessName('소고기 마을, 경기도 광주시, 140-2'), '소고기 마을');
  });

  // '도'로 끝난다는 이유만으로 잘라내면 진짜 목적지가 사라진다. 도 단위는
  // 이름을 나열해 두었기 때문에 이 둘은 살아남는다.
  test("'도'로 끝나는 지명은 주소로 오인하지 않는다", () => {
    assert.equal(businessName('우도 등대'), '우도 등대');
    assert.equal(businessName('가파도 청보리밭'), '가파도 청보리밭');
  });

  // 동·읍·리와 도로명은 상호명의 일부이기도 하다. 이것만 보고 잘라내면
  // 정작 목적지가 사라지고, 같은 날 두 곳이 같은 라벨로 뭉개져 경로 맵에서
  // 노드 하나가 통째로 없어진다.
  test('동네·도로명만 붙은 이름은 자르지 않는다', () => {
    assert.equal(businessName('성수동 카페'), '성수동 카페');
    assert.equal(businessName('연남동 카페'), '연남동 카페');
    assert.equal(businessName('이태원 경리단길'), '이태원 경리단길');
    assert.equal(businessName('삼청동 수제비'), '삼청동 수제비');
  });

  test('확실한 주소 토큰이 함께 있으면 동네·도로명도 걷어낸다', () => {
    assert.equal(businessName('카페 서울 성수동'), '카페');
    assert.equal(businessName('서울 용산구 경리단길 42 카페'), '카페');
  });

  test('여러 칸 띄어쓰기와 앞뒤 공백을 정리한다', () => {
    assert.equal(businessName('  소고기   마을  경기도 광주시 '), '소고기 마을');
  });
});
