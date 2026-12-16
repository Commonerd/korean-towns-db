/* ====== 사진 키 — 마을·조직·인물·사건 모두 같은 방식으로 사진을 갖는다 ======
   키는 `<종류>-<시트의 ID>`: town-1014 · org-12 · prs-3 · evt-7
   (ID 칸: town_id · org_id · prs_id · evt_id — 노드에서는 externalId)
   이 키가 시트 images 탭의 `key` 칸, 마을 행 `image` 칸의 `photo:<해시>` 토큰이 가리키는 파일 이름,
   /photos/<키>-<해시>.jpg 주소에 모두 쓰인다. */

export const PHOTO_KINDS = ['town', 'org', 'prs', 'evt'];

const KIND_BY_TYPE = { 마을: 'town', 조직: 'org', 인물: 'prs', 사건: 'evt' };

/** 노드 type(한국어) → 종류. 모르는 type 이면 '' */
export function photoKind(type) {
	return KIND_BY_TYPE[type] || '';
}

/** 노드 → `town-1014` 형태 키. 종류나 ID 가 없으면 '' */
export function photoKeyOf(node) {
	const kind = photoKind(node?.type);
	const id = String(node?.externalId ?? '').trim();
	return kind && /^\w{1,12}$/.test(id) ? `${kind}-${id}` : '';
}
