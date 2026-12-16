/**
 * 구글시트 확장 프로그램(Apps Script) — 마을 사진 업로드 접수.
 *
 * ⚠️ 이 파일은 이 저장소(npm build)에서 실행되지 않습니다. 구글시트 자체의
 *    Apps Script 편집기에 통째로 복사해 넣는 참고용 코드입니다.
 *
 * 흐름
 * ────
 *   사이트 상세페이지 "사진 등록" → /upload (루트 middleware.js 가 중계)
 *   → 이 웹앱 → ① 업로드 키 확인 ② 이미지 검증 ③ 구글 드라이브에 저장(링크 공개)
 *   → ④ towns 시트의 해당 마을 행 `image`·`image_credit` 칸에 URL 기록
 *   → ⑤ (auto-rebuild.gs.js 가 같은 프로젝트에 있으면) Vercel 재빌드 예약.
 *   재빌드가 끝나면 사이트에 사진이 나타납니다.
 *
 * 설치 방법
 * ─────────
 * 1. 시트 `towns` 탭 첫 줄(헤더)에 `image`, `image_credit` 칸이 있어야 합니다(없으면 자동으로 만듭니다).
 *    (선택) `image_preview` 칸을 만들어 두면 시트 셀 안에서 사진이 보이도록 =IMAGE() 수식을 넣어 줍니다.
 * 2. 업로드 키를 만듭니다. (키를 준 사람만 사진을 올릴 수 있습니다)
 *    Apps Script 좌측 톱니바퀴 "프로젝트 설정" → 맨 아래 "스크립트 속성" → 속성 추가
 *      - 속성 : UPLOAD_KEYS
 *      - 값   : 키1:홍길동,키2:김철수        (쉼표로 구분, `키:이름` — 이름은 기록용)
 *    키는 길고 추측하기 어렵게(20자 이상 무작위) 만드세요. 회수하려면 해당 항목을 지우고 저장하면 끝입니다.
 *    ⚠️ 이 데이터 시트는 "링크가 있는 모든 사용자" 공개라, 키를 시트 탭에 적으면 누구나 읽을 수 있습니다.
 *       그래서 키는 반드시 스크립트 속성(시트 밖)에만 둡니다. 속성이 비어 있으면 모든 업로드를 거절합니다.
 * 3. 이 파일 내용을 Apps Script 프로젝트에 새 파일로 붙여넣습니다.
 *    (auto-rebuild.gs.js / track-usage.gs.js 와 같은 프로젝트에 둬도 됩니다.)
 * 4. 우측 상단 "배포" → "새 배포" → 유형 "웹 앱"
 *      - 실행 사용자 : 나          ← 드라이브·시트에 쓰는 권한이 필요합니다
 *      - 액세스 권한 : 모든 사용자   ← 키 검사는 아래 코드가 합니다
 *    승인 화면에서 Drive·스프레드시트 권한을 허용하세요.
 * 5. 웹 앱 URL 을 Vercel 환경변수 `UPLOAD_URL` 로 넣고 재배포합니다.
 *    ⚠️ VITE_ 접두어를 붙이지 마세요(서버 middleware.js 만 읽습니다).
 * 6. 코드를 고친 뒤에는 "배포 관리 → 편집 → 새 버전 → 배포"까지 해야 반영됩니다.
 *
 * 보안
 * ────
 * - 키가 틀리면 아무것도 저장하지 않습니다. 같은 IP 에서 10분에 10번 틀리면 잠깐 막습니다.
 * - 이미지 형식(JPEG/PNG/WebP)은 파일 앞부분(매직 바이트)으로 확인합니다. 용량 상한 3MB.
 */

const TOWNS_SHEET_NAME = 'towns';
const LOG_SHEET_NAME = 'upload_log';
const DRIVE_FOLDER_NAME = 'korean-towns-db-images';
const MAX_BYTES = 3 * 1024 * 1024;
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

	const townId = String(req.townId || '').trim();
	if (!/^\d{1,9}$/.test(townId)) return { ok: false, error: 'bad-town' };

	const credit = String(req.credit || '').trim().slice(0, 300);
	if (!credit) return { ok: false, error: 'no-credit' };

	// 이미지 디코딩·검증
	let bytes;
	try {
		bytes = Utilities.base64Decode(String(req.data || ''));
	} catch (_) {
		return { ok: false, error: 'bad-image' };
	}
	if (!bytes.length) return { ok: false, error: 'bad-image' };
	if (bytes.length > MAX_BYTES) return { ok: false, error: 'too-big' };
	const mime = sniffMime_(bytes);
	if (!mime) return { ok: false, error: 'bad-image' };

	// 마을 행 찾기
	const sheet = townsSheet_();
	const table = sheet.getDataRange().getValues();
	const header = table[0].map((h) => String(h).trim().toLowerCase());
	const idCol = header.indexOf('town_id');
	if (idCol < 0) return { ok: false, error: 'server', message: 'town_id 칸이 없습니다' };
	let rowIndex = -1;
	for (let i = 1; i < table.length; i++) {
		if (String(table[i][idCol]).trim() === townId) {
			rowIndex = i + 1; // 1-based
			break;
		}
	}
	if (rowIndex < 0) return { ok: false, error: 'bad-town' };

	// 드라이브에 저장 (링크가 있는 모든 사용자 보기)
	const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
	const blob = Utilities.newBlob(bytes, mime, townId + '-' + Date.now() + '.' + ext);
	const file = driveFolder_().createFile(blob);
	file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
	const url = 'https://lh3.googleusercontent.com/d/' + file.getId() + '=w1200';

	// 시트 기록
	const imageCol = ensureColumn_(sheet, header, 'image');
	const creditCol = ensureColumn_(sheet, header, 'image_credit');
	sheet.getRange(rowIndex, imageCol).setValue(url);
	sheet.getRange(rowIndex, creditCol).setValue(credit);
	const previewCol = header.indexOf('image_preview') + 1;
	if (previewCol > 0) {
		const a1 = sheet.getRange(rowIndex, imageCol).getA1Notation();
		sheet.getRange(rowIndex, previewCol).setFormula('=IMAGE(' + a1 + ')');
	}

	logUpload_(uploader, townId, url, ip);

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

function driveFolder_() {
	const props = PropertiesService.getScriptProperties();
	const saved = props.getProperty('DRIVE_FOLDER_ID');
	if (saved) {
		try {
			return DriveApp.getFolderById(saved);
		} catch (_) {}
	}
	const folder = DriveApp.createFolder(DRIVE_FOLDER_NAME);
	props.setProperty('DRIVE_FOLDER_ID', folder.getId());
	return folder;
}

/* ---------- 시트 ---------- */

function townsSheet_() {
	const ss = SpreadsheetApp.getActive();
	return ss.getSheetByName(TOWNS_SHEET_NAME) || ss.getSheets()[0];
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

function logUpload_(who, townId, url, ip) {
	const ss = SpreadsheetApp.getActive();
	let sheet = ss.getSheetByName(LOG_SHEET_NAME);
	if (!sheet) {
		sheet = ss.insertSheet(LOG_SHEET_NAME);
		sheet.appendRow(['time', 'who', 'town_id', 'url', 'ip']);
	}
	sheet.appendRow([new Date(), who, townId, url, ip]);
}

function json_(obj) {
	return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
