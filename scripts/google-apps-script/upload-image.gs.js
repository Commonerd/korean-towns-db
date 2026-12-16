/**
 * 구글시트 확장 프로그램(Apps Script) — 사진 업로드 접수 (사진을 시트에 글자로 저장).
 * 마을·조직·인물·사건 네 종류 모두 같은 방식으로 받습니다.
 *
 * ⚠️ 이 파일은 이 저장소(npm build)에서 실행되지 않습니다. 구글시트 자체의
 *    Apps Script 편집기에 통째로 복사해 넣는 참고용 코드입니다.
 *
 * 흐름
 * ────
 *   사이트 상세페이지 "사진 등록" → /upload (루트 middleware.js 가 중계)
 *   → 이 웹앱 → ① 업로드 키 확인 ② JPEG 검증
 *   → ③ 사진을 base64 글자로 바꿔 `images` 탭에 4만 자씩 쪼개 행으로 저장
 *       (한 칸에 5만 자까지만 들어가서 쪼갠다. 열: key | seq | data | sha1 | time)
 *       key 는 `<종류>-<ID>`: town-1014 · org-12 · prs-3 · evt-7
 *   → ④ 그 종류 시트(마을/조직/인물/사건)의 해당 행 `image` 칸에 `photo:<해시>` 토큰, `image_credit` 칸에 출처 기록
 *   → ⑤ (auto-rebuild.gs.js 가 같은 프로젝트에 있으면) Vercel 재빌드 예약.
 *   재빌드 때 사이트가 images 탭 조각을 합쳐 /photos/<키>-<해시>.jpg 파일로 만듭니다.
 *   구글 드라이브는 쓰지 않습니다(드라이브 권한이 필요 없음).
 *
 * `action: 'check'` 요청은 키가 유효한지만 알려 주고 아무것도 저장하지 않습니다(사이트의 "키만 저장").
 *
 * 설치 방법
 * ─────────
 * 1. 각 종류 시트(마을·조직·인물·사건) 첫 줄(헤더)에 `image`, `image_credit` 칸이 있으면 쓰고, 없으면 자동으로 만듭니다.
 *    시트는 이름이 아니라 아래 KINDS 의 gid(주소창 `#gid=숫자`)로 찾습니다 — 탭 이름을 바꿔도 됩니다.
 *    `images` 탭도 없으면 자동으로 만듭니다(key | seq | data | sha1 | time).
 * 2. 업로드 키를 만듭니다. (키를 준 사람만 사진을 올릴 수 있습니다)
 *    Apps Script 좌측 톱니바퀴 "프로젝트 설정" → 맨 아래 "스크립트 속성" → 속성 추가
 *      - 속성 : UPLOAD_KEYS
 *      - 값   : 키1:홍길동,키2:김철수        (쉼표로 구분, `키:이름` — 이름은 기록용)
 *    키는 길고 추측하기 어렵게(20자 이상 무작위) 만드세요. 회수하려면 해당 항목을 지우고 저장하면 끝입니다.
 *    ⚠️ 이 데이터 시트는 "링크가 있는 모든 사용자" 공개라, 키를 시트 탭에 적으면 누구나 읽을 수 있습니다.
 *       그래서 키는 반드시 스크립트 속성(시트 밖)에만 둡니다. 속성이 비어 있으면 모든 업로드를 거절합니다.
 *    ⚠️ 시트에서 "확장 프로그램 → Apps Script" 로 연 프로젝트가 아니라 script.google.com 에서 따로 만든
 *       프로젝트라면, 같은 곳에 속성 SPREADSHEET_ID 도 추가하세요(값: 시트 주소 `…/d/<이 부분>/edit`).
 * 3. 이 파일 내용을 Apps Script 프로젝트에 새 파일로 붙여넣습니다.
 *    (auto-rebuild.gs.js / track-usage.gs.js 와 같은 프로젝트에 둬도 됩니다.)
 * 4. 우측 상단 "배포" → "새 배포" → 유형 "웹 앱"
 *      - 실행 사용자 : 나          ← 시트에 쓰는 권한이 필요합니다
 *      - 액세스 권한 : 모든 사용자   ← 키 검사는 아래 코드가 합니다
 *    승인 화면에서 스프레드시트 권한을 허용하세요.
 * 5. 웹 앱 URL 을 Vercel 환경변수 `UPLOAD_URL` 로 넣고 재배포합니다.
 *    ⚠️ VITE_ 접두어를 붙이지 마세요(서버 middleware.js 만 읽습니다).
 * 6. 코드를 고친 뒤에는 "배포 관리 → 편집 → 새 버전 → 배포"까지 해야 반영됩니다.
 *
 * 제한·보안
 * ────────
 * - 사진은 JPEG 만, 디코딩 후 150KB 이하(사이트가 가로 800px·100KB 안팎으로 줄여 보냅니다).
 *   그보다 크면 images 탭이 빨리 무거워지므로 거절합니다.
 * - 키가 틀리면 아무것도 저장하지 않습니다. 같은 IP 에서 10분에 10번 틀리면 잠깐 막습니다.
 * - images 탭은 데이터 시트와 같이 공개 범위가 넓으니 비밀 사진은 올리지 마세요.
 */

/* 종류별 시트: gid(= sheets.js 의 targets 와 같은 값) 와 ID 칸 이름.
   ⚠️ 시트의 gid 가 다르면 여기를 고치세요(시트 주소창 `#gid=숫자`). */
const KINDS = {
	town: { gid: 0, idHeaders: ['town_id'] },
	org: { gid: 1633831664, idHeaders: ['org_id'] },
	prs: { gid: 997795861, idHeaders: ['prs_id', 'prs_is'] },
	evt: { gid: 1560552606, idHeaders: ['evt_id'] }
};
const LOG_SHEET_NAME = 'upload_log';
const IMAGES_SHEET_NAME = 'images';
const MAX_BYTES = 150 * 1024;
const CHUNK_CHARS = 40000; // 셀 한도 5만 자보다 여유 있게
const MAX_FAILS = 10; // 10분 창 안에서 같은 IP 의 틀린 키 허용 횟수

function doPost(e) {
	const lock = LockService.getScriptLock();
	try {
		lock.waitLock(20000);
		const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
		return json_(handleUpload_(req));
	} catch (err) {
		return json_({ ok: false, error: 'server', message: String((err && err.message) || err) });
	} finally {
		try {
			lock.releaseLock();
		} catch (_) {}
	}
}

/** 브라우저 주소창으로 열어 보면 살아 있는지만 알려 준다 */
function doGet() {
	return json_({ ok: true, service: 'korean-towns-db upload' });
}

function handleUpload_(req) {
	const ip = String(req.ip || 'unknown').slice(0, 64);

	if (isLockedOut_(ip)) return { ok: false, error: 'locked' };

	const uploader = findKeyOwner_(String(req.key || ''));
	if (!uploader) {
		recordFail_(ip);
		return { ok: false, error: 'bad-key' };
	}

	// 사이트의 "키만 저장" — 키가 유효한지만 알려 주고 아무것도 저장하지 않는다
	if (req.action === 'check') return { ok: true };

	// 종류와 ID (예전 클라이언트의 townId 도 마을로 받아 준다)
	const kind = String(req.kind || (req.townId ? 'town' : '')).trim();
	const id = String(req.id || req.townId || '').trim();
	if (!KINDS[kind] || !/^\w{1,12}$/.test(id)) return { ok: false, error: 'bad-town' };
	const photoKey = kind + '-' + id;

	const credit = String(req.credit || '').trim().slice(0, 300);
	if (!credit) return { ok: false, error: 'no-credit' };

	// 이미지 디코딩·검증 (JPEG 만)
	let bytes;
	try {
		bytes = Utilities.base64Decode(String(req.data || ''));
	} catch (_) {
		return { ok: false, error: 'bad-image' };
	}
	if (!bytes.length) return { ok: false, error: 'bad-image' };
	if (bytes.length > MAX_BYTES) return { ok: false, error: 'too-big' };
	if (sniffMime_(bytes) !== 'image/jpeg') return { ok: false, error: 'bad-image' };

	// 해당 종류 시트에서 행 찾기
	const sheet = sheetByGid_(KINDS[kind].gid);
	if (!sheet) return { ok: false, error: 'server', message: kind + ' 시트(gid ' + KINDS[kind].gid + ')를 찾을 수 없습니다' };
	const table = sheet.getDataRange().getValues();
	const header = table[0].map((h) => String(h).trim().toLowerCase());
	let idCol = -1;
	for (let k = 0; k < KINDS[kind].idHeaders.length && idCol < 0; k++) idCol = header.indexOf(KINDS[kind].idHeaders[k]);
	if (idCol < 0) return { ok: false, error: 'server', message: KINDS[kind].idHeaders[0] + ' 칸이 없습니다' };
	let rowIndex = -1;
	for (let i = 1; i < table.length; i++) {
		if (String(table[i][idCol]).trim() === id) {
			rowIndex = i + 1; // 1-based
			break;
		}
	}
	if (rowIndex < 0) return { ok: false, error: 'bad-town' };

	// 해시(주소에 들어가 캐시를 갱신한다)와 글자 조각
	const hash = sha1Hex_(bytes).slice(0, 8);
	const b64 = Utilities.base64Encode(bytes); // 줄바꿈 없는 순수 base64 (빌드가 그대로 합쳐 디코딩)
	const chunks = [];
	for (let i = 0; i < b64.length; i += CHUNK_CHARS) chunks.push(b64.slice(i, i + CHUNK_CHARS));

	// images 탭: 이 마을의 이전 조각을 지우고 새로 쌓는다
	const imgSheet = imagesSheet_();
	replaceChunks_(imgSheet, photoKey, hash, chunks);

	// 해당 종류 시트: 토큰과 출처
	const imageCol = ensureColumn_(sheet, header, 'image');
	const creditCol = ensureColumn_(sheet, header, 'image_credit');
	sheet.getRange(rowIndex, imageCol).setValue('photo:' + hash);
	sheet.getRange(rowIndex, creditCol).setValue(credit);
	const url = 'photo:' + hash;

	logUpload_(uploader, photoKey, url, ip);

	// 스크립트가 시트를 고쳐도 onChange 트리거는 울리지 않으므로 직접 재빌드 예약
	// (auto-rebuild.gs.js 를 같은 프로젝트에 넣었을 때만 동작)
	try {
		if (typeof onSheetChange === 'function') onSheetChange();
	} catch (_) {}

	return { ok: true, url: url };
}

/* ---------- 키 ---------- */

function findKeyOwner_(key) {
	if (!key || key.length < 8) return null;

	const prop = PropertiesService.getScriptProperties().getProperty('UPLOAD_KEYS');
	if (!prop) return null;

	const pairs = prop.split(',');
	for (let i = 0; i < pairs.length; i++) {
		const idx = pairs[i].indexOf(':');
		const k = (idx < 0 ? pairs[i] : pairs[i].slice(0, idx)).trim();
		const name = idx < 0 ? '' : pairs[i].slice(idx + 1).trim();
		if (k && k === key) return name || 'key';
	}
	return null;
}

function isLockedOut_(ip) {
	const n = Number(CacheService.getScriptCache().get('fail:' + ip) || 0);
	return n >= MAX_FAILS;
}

function recordFail_(ip) {
	const cache = CacheService.getScriptCache();
	const n = Number(cache.get('fail:' + ip) || 0) + 1;
	cache.put('fail:' + ip, String(n), 600);
}

/* ---------- 이미지 ---------- */

function sha1Hex_(bytes) {
	return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_1, bytes)
		.map(function (b) {
			return ('0' + ((b + 256) % 256).toString(16)).slice(-2);
		})
		.join('');
}

function imagesSheet_() {
	const ss = spreadsheet_();
	let sheet = ss.getSheetByName(IMAGES_SHEET_NAME);
	if (!sheet) {
		sheet = ss.insertSheet(IMAGES_SHEET_NAME);
		sheet.appendRow(['key', 'seq', 'data', 'sha1', 'time']);
		// 아주 긴 글자 칸이 시트를 어지럽히지 않게 자동 줄바꿈을 끈다
		sheet.getRange('C:C').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
	} else if (String(sheet.getRange('A1').getValue()).trim() === 'town_id') {
		// 예전(마을만 지원하던) 형식 → key 로 바꾸고 기존 값 앞에 town- 을 붙인다
		sheet.getRange('A1').setValue('key');
		const last = sheet.getLastRow();
		if (last >= 2) {
			const range = sheet.getRange(2, 1, last - 1, 1);
			range.setNumberFormat('@');
			range.setValues(
				range.getValues().map(function (r) {
					return [/^\d+$/.test(String(r[0]).trim()) ? 'town-' + String(r[0]).trim() : String(r[0])];
				})
			);
		}
	}
	return sheet;
}

function replaceChunks_(sheet, photoKey, hash, chunks) {
	// 이전 조각 삭제 (아래에서 위로 — 행 번호가 밀리지 않게)
	const last = sheet.getLastRow();
	if (last >= 2) {
		const ids = sheet.getRange(2, 1, last - 1, 1).getValues();
		for (let i = ids.length - 1; i >= 0; i--) {
			if (String(ids[i][0]).trim() === photoKey) sheet.deleteRow(i + 2);
		}
	}
	const now = new Date();
	const rows = chunks.map(function (c, i) {
		return [photoKey, i + 1, c, hash, now];
	});
	const start = Math.max(sheet.getLastRow(), 1) + 1;
	// key·data·sha1 은 텍스트 서식으로 기록한다.
	//  - data 조각이 '+' 로 시작하면 시트가 수식으로 해석할 수 있다
	//  - sha1 앞 8자리가 숫자뿐이면 앞의 0 이 사라질 수 있다
	[1, 3, 4].forEach(function (col) {
		sheet.getRange(start, col, rows.length, 1).setNumberFormat('@');
	});
	sheet.getRange(start, 1, rows.length, 5).setValues(rows);
}

function sniffMime_(b) {
	// JPEG: FF D8 FF / PNG: 89 50 4E 47 / WebP: "RIFF"....."WEBP"
	const u = function (i) {
		return (b[i] + 256) % 256;
	};
	if (u(0) === 0xff && u(1) === 0xd8 && u(2) === 0xff) return 'image/jpeg';
	if (u(0) === 0x89 && u(1) === 0x50 && u(2) === 0x4e && u(3) === 0x47) return 'image/png';
	if (
		u(0) === 0x52 && u(1) === 0x49 && u(2) === 0x46 && u(3) === 0x46 &&
		u(8) === 0x57 && u(9) === 0x45 && u(10) === 0x42 && u(11) === 0x50
	)
		return 'image/webp';
	return '';
}

/* ---------- 시트 ---------- */

/** 데이터 시트. 시트에서 "확장 프로그램 → Apps Script" 로 만든(시트에 붙은) 프로젝트면 그 시트를 쓰고,
 *  script.google.com 에서 따로 만든(독립) 프로젝트면 getActive() 가 비어 있으므로
 *  스크립트 속성 SPREADSHEET_ID(시트 주소의 /d/ 와 /edit 사이 문자열)로 연다. */
function spreadsheet_() {
	const bound = SpreadsheetApp.getActive();
	if (bound) return bound;
	const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
	if (!id) {
		throw new Error(
			'시트에 연결되지 않은 프로젝트입니다. 스크립트 속성 SPREADSHEET_ID 에 시트 ID(주소의 /d/ 와 /edit 사이)를 넣으세요'
		);
	}
	return SpreadsheetApp.openById(id.trim());
}


function sheetByGid_(gid) {
	const sheets = spreadsheet_().getSheets();
	for (let i = 0; i < sheets.length; i++) {
		if (sheets[i].getSheetId() === gid) return sheets[i];
	}
	return null;
}

/** header(소문자 배열)에서 칸을 찾고 없으면 맨 끝에 만든다. 1-based 열 번호를 돌려준다. */
function ensureColumn_(sheet, header, name) {
	const i = header.indexOf(name);
	if (i >= 0) return i + 1;
	const col = header.length + 1;
	sheet.getRange(1, col).setValue(name);
	header.push(name);
	return col;
}

function logUpload_(who, photoKey, url, ip) {
	const ss = spreadsheet_();
	let sheet = ss.getSheetByName(LOG_SHEET_NAME);
	if (!sheet) {
		sheet = ss.insertSheet(LOG_SHEET_NAME);
		sheet.appendRow(['time', 'who', 'key', 'url', 'ip']);
	}
	sheet.appendRow([new Date(), who, photoKey, url, ip]);
}

function json_(obj) {
	return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
