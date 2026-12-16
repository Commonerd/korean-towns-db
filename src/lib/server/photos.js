/* ====== 시트에 글자로 저장된 마을 사진 → 빌드 시점에 이미지 파일로 복원 ======
   사이트 "사진 등록"은 사진을 base64 로 바꿔 시트 `images` 탭에 조각(행)으로 쌓는다
   (한 칸 5만 자 제한 때문에 4만 자씩 쪼갬). 열: key | seq | data | sha1 | time
   key 는 `<종류>-<ID>` — town-1014 · org-12 · prs-3 · evt-7 (data/photoKeys.js).
   해당 노드 행의 `image` 칸에는 `photo:<sha1 앞 8자리>` 토큰만 적혀 있고, 여기서 조각을 합쳐
   바이트로 되돌린 뒤 /photos/<키>-<해시>.jpg 로 프리렌더한다.
   (해시가 주소에 들어가므로 사진을 바꾸면 주소도 바뀌어 캐시가 자동으로 갱신된다.)

   ⚠️ 서버(빌드/dev) 전용이다. 브라우저의 30초 폴링은 sheets.js 를 그대로 쓰므로
      여기에 있는 무거운 시트 다운로드가 클라이언트로 새어 들어가면 안 된다. */
import { createHash } from 'node:crypto';
import { building } from '$app/environment';
import { spreadsheetId } from '$lib/config.js';
import { csvToArray, buildHeaderMap, getCol } from '$lib/data/csv.js';

export const PHOTOS_SHEET_NAME = 'images';

let cached = null;

/** @returns {Promise<Map<string, {hash: string, bytes: Buffer}>>} 키(town-1014 …) → 사진 */
export function loadPhotos() {
	if (!cached) cached = fetchPhotos();
	return cached;
}

async function fetchPhotos() {
	const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(PHOTOS_SHEET_NAME)}`;
	const res = await fetch(url);
	if (!res.ok) throw new Error(`사진 탭(${PHOTOS_SHEET_NAME}) 응답 오류 (HTTP ${res.status})`);

	const records = csvToArray(await res.text());
	const out = new Map();
	if (!records.length) return out;

	const headerMap = buildHeaderMap(records[0]);
	/* 탭이 없으면 gviz 가 첫 시트(towns)를 돌려줄 수 있다 — 헤더로 걸러 낸다.
	   예전 헤더(town_id)로 쌓인 조각은 마을(town-) 키로 읽어 들인다. */
	const keyCol = 'key' in headerMap ? 'key' : 'town_id' in headerMap ? 'town_id' : '';
	if (!keyCol || !('seq' in headerMap) || !('data' in headerMap)) return out;

	const chunks = new Map(); // 키 → [{seq, data}]
	for (let i = 1; i < records.length; i++) {
		const row = records[i];
		let id = getCol(row, headerMap, keyCol).trim();
		if (keyCol === 'town_id' && /^\d+$/.test(id)) id = `town-${id}`;
		const seq = Number(getCol(row, headerMap, 'seq'));
		const data = getCol(row, headerMap, 'data').trim();
		if (!id || !Number.isFinite(seq) || !data) continue;
		if (!chunks.has(id)) chunks.set(id, []);
		chunks.get(id).push({ seq, data });
	}

	for (const [id, list] of chunks) {
		list.sort((a, b) => a.seq - b.seq);
		const bytes = Buffer.from(list.map((c) => c.data).join(''), 'base64');
		// JPEG 매직 바이트가 아니면 버린다(깨진 조각 방지)
		if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {
			console.warn(`[코리아타운 DB] 사진 ${id}: JPEG 가 아니어서 건너뜁니다`);
			continue;
		}
		const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 8);
		out.set(id, { hash, bytes });
	}
	return out;
}

/* nodes 중 `/photos/…` 를 가리키는 것만, 실제로 사진이 복원되는 경우에만 남긴다.
   프리렌더 크롤러는 페이지가 가리키는 주소가 404 면 빌드를 실패시키므로,
   "참조하는 주소 = 만들어지는 파일" 이 항상 같아야 한다. */
export async function resolveNodePhotos(nodes) {
	const refs = nodes.filter((n) => typeof n.image === 'string' && n.image.startsWith('/photos/'));
	if (!refs.length) return nodes;

	let photos;
	try {
		photos = await loadPhotos();
	} catch (e) {
		/* 빌드 중에 사진 탭을 못 읽으면 업로드된 사진이 조용히 사라진 채 배포된다 — 세운다. */
		if (building) throw new Error(`[코리아타운 DB] 업로드 사진을 읽지 못했습니다: ${e?.message ?? e}`);
		console.warn('[코리아타운 DB] 업로드 사진을 읽지 못했습니다 (dev: 사진 없이 계속)', e);
		photos = new Map();
	}

	for (const n of refs) {
		const wanted = n.image.match(/^\/photos\/((?:town|org|prs|evt)-\w+)-([0-9a-f]{8})\.jpg$/);
		const got = wanted && photos.get(wanted[1]);
		if (!got || got.hash !== wanted[2]) {
			console.warn(`[코리아타운 DB] 사진 토큰과 시트 조각이 맞지 않아 건너뜁니다: ${n.image}`);
			n.image = '';
		}
	}
	return nodes;
}
