export function escapeHtml(s) {
	if (s === null || s === undefined) return '';
	return String(s).replace(
		/[&<>"']/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
	);
}

// http(s):// 로 시작하는 것뿐 아니라, 프로토콜 없이 www. 로 시작하는 (비기술 편집자가
// 흔히 그대로 붙여넣는) 주소도 잡는다.
const URL_RE = /https?:\/\/[^\s<>"']+|www\.[^\s<>"']+/gi;

/* 텍스트 안의 URL 만 <a> 로 바꾸고 나머지는 이스케이프.
   출처(source)/위치 근거 같은 필드에 인용문과 URL이 섞여 들어오는 경우를 위한 것.
   {@html} 로만 렌더링해야 한다(직접 <dd>{v}</dd> 로 쓰면 안 됨). */
export function linkify(text) {
	const s = String(text ?? '');
	if (!s) return '';

	let out = '';
	let last = 0;
	for (const m of s.matchAll(URL_RE)) {
		const start = m.index;
		const raw = m[0];
		// URL 끝에 붙은 문장부호(닫는 괄호·마침표·쉼표 등)는 링크에서 제외
		const trailMatch = raw.match(/[).,;:'"”’]+$/);
		const trail = trailMatch ? trailMatch[0] : '';
		const url = trail ? raw.slice(0, -trail.length) : raw;
		// www. 로 시작해 프로토콜이 없는 경우 href 에는 https:// 를 보충 (표시 텍스트는 원문 그대로)
		const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;

		out += escapeHtml(s.slice(last, start));
		out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>${escapeHtml(trail)}`;
		last = start + raw.length;
	}
	out += escapeHtml(s.slice(last));
	return out;
}

/* JSON-LD <script> 문자열. {@html} 로 <svelte:head> 에 넣어 쓴다.
   `<` 를 유니코드 이스케이프해, 설명 안에 </script> 가 섞여 들어와도 태그가 깨지지 않게 한다. */
export function jsonLdScript(obj) {
	const json = JSON.stringify(obj, (_k, v) => (v === '' || v == null ? undefined : v)).replace(
		/</g,
		'\\u003c'
	);
	return `<script type="application/ld+json">${json}<\/script>`;
}

/* 시트 `image` 칸의 값을 그대로 <img src> 에 넣지 않도록 거른다. 허용하는 것:
   - `photo:<해시8자리>` — 사이트 "사진 등록"이 남기는 토큰. /photos/<키>-<해시>.jpg 로 바꾼다
     (키 = town-1014 · org-12 · prs-3 · evt-7, 실제 파일은 빌드 때 시트 images 탭에서 복원 — server/photos.js)
   - 사이트 안 경로(/images/…) · https:// 주소.
   javascript: · data: · http: 는 버린다. */
export function safeImageUrl(value, photoKey = '') {
	const v = String(value ?? '').trim();
	if (!v) return '';
	const token = v.match(/^photo:([0-9a-f]{8})$/);
	if (token) return /^(town|org|prs|evt)-\w{1,12}$/.test(String(photoKey)) ? `/photos/${photoKey}-${token[1]}.jpg` : '';
	if (/^\/images\/[\w./-]+$/.test(v)) return v;
	if (/^https:\/\/[^\s<>"']+$/i.test(v)) return v;
	return '';
}

/* 구글 이미지 서버(lh3.googleusercontent.com/d/<id>=w1200) 주소는 끝의 =w숫자 로 크기를 바꿀 수
   있다. 팝업 썸네일 등 작게 쓸 때 전송량을 줄인다. 그 외 주소는 그대로 돌려준다. */
export function imageSized(url, width) {
	return /^https:\/\/lh3\.googleusercontent\.com\//.test(url ?? '')
		? url.replace(/=w\d+.*$/, '') + `=w${width}`
		: url;
}

/* og:image 같은 곳에 쓸 절대 주소 — 이미 https:// 면 그대로, 사이트 경로면 호출자가 absUrl 로 감싼다 */
export function isAbsoluteUrl(url) {
	return /^https?:\/\//i.test(url ?? '');
}
