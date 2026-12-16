/* ====== 사진 업로드 공용 로직 (상세페이지 폼 + 지도 팝업이 같이 쓴다) — 마을·조직·인물·사건 공통 ======
   사진은 시트에 글자(base64)로 저장되므로 브라우저에서 작게 줄인다
   (긴 변 800px 이하·JPEG·약 100KB — 서버 상한은 150KB).
   키 검사·검증·시트 기록은 전부 서버(Apps Script)가 한다. 여기의 검사는 사용자에게 빨리
   알려 주기 위한 것일 뿐 보안 장치가 아니다. */

export const UPLOAD_KEY_STORE = 'ktdb-upload-key';

const SIDES = [800, 640, 480, 360];
const QUALITIES = [0.82, 0.7, 0.58, 0.46];
const TARGET_BYTES = 100 * 1024;
const KNOWN_ERRORS = ['bad-key', 'locked', 'too-big', 'bad-image', 'no-credit', 'not-configured', 'bad-town', 'server'];

/* 서버 응답 → 실패 결과. error 는 화면 문구용 코드, detail 은 원인 파악용(서버 메시지·HTTP 상태). */
function failure(res, out) {
	const error = KNOWN_ERRORS.includes(out?.error) ? out.error : 'other';
	const detail = out?.message || (error === 'other' ? out?.error || (res ? `HTTP ${res.status}` : 'network') : '');
	return { ok: false, error, detail: String(detail || '').slice(0, 160) };
}

/* ---- 키: 성공한 키는 이 브라우저(localStorage)에 남겨 다음부터 자동으로 쓴다 ---- */
export function getUploadKey() {
	try {
		return localStorage.getItem(UPLOAD_KEY_STORE) || '';
	} catch {
		return '';
	}
}

export function saveUploadKey(key) {
	try {
		localStorage.setItem(UPLOAD_KEY_STORE, key);
		return true;
	} catch {
		return false;
	}
}

export function clearUploadKey() {
	try {
		localStorage.removeItem(UPLOAD_KEY_STORE);
	} catch {
		/* 무시 */
	}
}

/* 사진을 줄여 JPEG base64(접두어 없는 순수 데이터)로 만든다. */
export async function shrinkImage(file) {
	const bitmap = await createImageBitmap(file);
	let blob = null;
	outer: for (const side of SIDES) {
		const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
		const w = Math.max(1, Math.round(bitmap.width * scale));
		const h = Math.max(1, Math.round(bitmap.height * scale));
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d');
		ctx.fillStyle = '#ffffff'; // 투명 PNG 를 JPEG 로 바꿀 때 검게 되지 않도록
		ctx.fillRect(0, 0, w, h);
		ctx.drawImage(bitmap, 0, 0, w, h);
		for (const q of QUALITIES) {
			blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));
			if (blob && blob.size <= TARGET_BYTES) break outer;
		}
	}
	bitmap.close?.();
	if (!blob) throw new Error('encode');
	const dataUrl = await new Promise((res, rej) => {
		const r = new FileReader();
		r.onload = () => res(r.result);
		r.onerror = rej;
		r.readAsDataURL(blob);
	});
	return { data: String(dataUrl).split(',')[1], dataUrl };
}

/* 사진 한 장 올리기. kind = 'town'|'org'|'prs'|'evt', id = 해당 시트의 ID. 성공하면 키를 저장한다.
   @returns {Promise<{ok: true, dataUrl: string} | {ok: false, error: string}>}
   실패 시 error 는 화면 문구 코드('bad-key'|'locked'|'too-big'|'bad-image'|'no-credit'|'not-configured'|'bad-town'|'server'|'other'),
   detail 은 서버가 준 메시지/HTTP 상태(원인 파악용) */
export async function uploadPhoto({ key, kind, id, credit, file }) {
	if (!key?.trim()) return { ok: false, error: 'bad-key' };
	if (!file) return { ok: false, error: 'bad-image' };
	if (!credit?.trim()) return { ok: false, error: 'no-credit' };

	let shrunk;
	try {
		shrunk = await shrinkImage(file);
	} catch {
		return { ok: false, error: 'bad-image' };
	}

	try {
		const res = await fetch('/upload', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ key: key.trim(), kind, id: String(id), credit: credit.trim(), data: shrunk.data })
		});
		let out = null;
		try {
			out = await res.json();
		} catch {
			/* JSON 이 아니면 아래에서 other 로 처리 */
		}
		if (out?.ok) {
			saveUploadKey(key.trim());
			return { ok: true, dataUrl: shrunk.dataUrl };
		}
		return failure(res, out);
	} catch {
		return failure(null, null);
	}
}

/* "키만 저장" — 서버에 키가 유효한지만 물어보고(아무것도 저장하지 않음), 맞을 때만 이 브라우저에 저장한다.
   틀린 키가 저장돼 팝업 등록 UI 가 엉뚱하게 동작하는 일을 막는다.
   @returns {Promise<{ok: true} | {ok: false, error: string}>} */
export async function saveKeyOnly(key) {
	if (!key?.trim()) return { ok: false, error: 'bad-key' };
	try {
		const res = await fetch('/upload', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ action: 'check', key: key.trim() })
		});
		let out = null;
		try {
			out = await res.json();
		} catch {
			/* JSON 이 아니면 other */
		}
		if (out?.ok) {
			saveUploadKey(key.trim());
			return { ok: true };
		}
		return failure(res, out);
	} catch {
		return failure(null, null);
	}
}
