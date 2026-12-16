/* ====== Vercel Routing Middleware ======
   프레임워크 무관하게 프로젝트 루트에 두면 Vercel 이 매 요청 전에 실행한다.
   두 경로를 맡는다.

   /nodes.geojson  실제 파일 요청. adapter-static 배포본에서는 그냥 정적 파일이라
                   SvelteKit 코드(+server.js)가 실 요청에 관여하지 못한다 — 여기서만
                   "누가 실제로 받아갔는지"를 잡을 수 있다. 기록만 하고 그대로 통과시킨다.

   /track          사이트 버튼 클릭 핑의 중계소. 브라우저가 Apps Script 로 직접 쏘면
                   (1) Vercel 을 안 거쳐 IP 를 붙일 수 없고 (2) Apps Script URL 이
                   클라이언트 번들에 노출돼 누구나 가짜 로그를 넣을 수 있다.
                   그래서 브라우저는 같은 오리진의 /track 으로만 보내고, 실제 시트 주소는
                   서버(여기)만 안다.

   /upload         마을 사진 등록. 브라우저가 보낸 JSON({key, kind, id, credit, data})을 Apps Script
                   (upload-image.gs.js)로 중계한다. 키 검사·이미지 검증·시트 기록은 전부 거기서 하고,
                   여기서는 ① 같은 사이트에서 온 POST 인지 ② 크기 상한 ③ 요청 IP 첨부만 맡는다.
                   (Apps Script 주소가 클라이언트에 노출되지 않게 하려는 이유는 /track 과 같다.)

   ⚠️ 이건 "차단"이 아니라 "기록"이다. 실제 DDoS 방어는 Vercel 이 플랫폼 차원에서
      기본 제공하는 공격 방어에 맡기고, 여기서는 이상 트래픽을 나중에 시트에서 눈으로
      확인할 수 있게 IP·출처를 남기는 것까지만 한다. */

export const config = { matcher: ['/nodes.geojson', '/track', '/upload'] };

/* 시트(Apps Script 웹앱) 주소. 클라이언트에 노출되지 않으므로 VITE_ 접두어가 필요 없다.
   이미 VITE_TRACK_URL 로 등록해 뒀다면 그대로 인식한다. */
const TRACK_URL = process.env.TRACK_URL || process.env.VITE_TRACK_URL || '';

/* 사진 업로드를 받을 Apps Script 웹앱 주소 (서버 전용 — VITE_ 접두어 금지) */
const UPLOAD_URL = process.env.UPLOAD_URL || '';
/* base64 로 부풀려진 본문 상한. 클라이언트는 1.2MB 안팎으로 줄여 보내고, Apps Script 가 3MB 로 다시 막는다. */
const UPLOAD_MAX_BODY = 4 * 1024 * 1024;

/* 사이트에서 보내는 클릭 이벤트만 받는다(임의 문자열로 시트를 더럽히지 못하게). */
const CLIENT_EVENTS = ['download-file', 'copy-url'];

/* User-Agent 로만 정체가 드러나는 데스크톱·서버 도구들 */
const UA_TOOLS = [
	[/QGIS/i, 'QGIS'],
	[/ArcGIS|Esri/i, 'ArcGIS'],
	[/GDAL|OGR/i, 'GDAL/OGR'],
	[/Mapbox/i, 'Mapbox'],
	[/python|requests|urllib|httpx|aiohttp/i, 'Python'],
	[/curl/i, 'curl'],
	[/wget/i, 'wget'],
	[/postman/i, 'Postman'],
	[/bot|crawler|spider/i, 'bot/crawler']
];

export default function middleware(request, context) {
	const url = new URL(request.url);

	if (url.pathname === '/upload') return handleUpload(request);

	if (url.pathname === '/track') {
		const event = url.searchParams.get('event') || '';
		if (CLIENT_EVENTS.includes(event)) {
			log(request, context, event, url.searchParams.get('page') || '');
		}
		// 내용 없는 응답. sendBeacon 은 응답을 읽지 않으므로 204 로 충분하다.
		return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
	}

	// /nodes.geojson — 기록 후 반환값 없이 통과(정적 파일 서빙에 지연 없음).
	log(request, context, 'geojson-fetch', url.pathname);
}

function log(request, context, event, page) {
	if (!TRACK_URL) return;

	const params = new URLSearchParams({
		event,
		page,
		ip: clientIp(request),
		source: detectSource(request)
	});

	// waitUntil 로 백그라운드 전송 — 응답을 붙잡아 두지 않는다.
	context.waitUntil(fetch(`${TRACK_URL}?${params}`).catch(() => {}));
}

function clientIp(request) {
	const forwardedFor = request.headers.get('x-forwarded-for') || '';
	return request.headers.get('x-real-ip') || forwardedFor.split(',')[0].trim() || 'unknown';
}

/* 어느 서비스가 가져갔는지 추정한다.
   - kepler.gl·geojson.io·Felt 처럼 브라우저에서 도는 도구는 Origin/Referer 에 정체가 드러난다.
   - QGIS·GDAL·curl 처럼 브라우저 밖에서 도는 도구는 User-Agent 로만 알 수 있다. */
function detectSource(request) {
	const host = hostOf(request.headers.get('origin')) || hostOf(request.headers.get('referer'));
	if (host) return host === hostOf(request.url) ? 'self' : host;

	const ua = request.headers.get('user-agent') || '';
	for (const [pattern, name] of UA_TOOLS) {
		if (pattern.test(ua)) return name;
	}
	return ua ? ua.slice(0, 80) : 'unknown';
}

function hostOf(value) {
	try {
		return new URL(value).host;
	} catch {
		return '';
	}
}
 

function jsonResponse(body, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
	});
}

/* 사진 업로드 중계. 여기서 키를 검사하지는 않는다 — 키는 Apps Script 스크립트 속성에만 있다. */
async function handleUpload(request) {
	if (request.method !== 'POST') return jsonResponse({ ok: false, error: 'method' }, 405);
	if (!UPLOAD_URL) return jsonResponse({ ok: false, error: 'not-configured' }, 503);

	// 다른 사이트의 페이지가 이 중계를 쓰지 못하게: Origin 이 이 사이트와 같을 때만 통과
	const origin = hostOf(request.headers.get('origin'));
	if (!origin || origin !== hostOf(request.url)) {
		return jsonResponse({ ok: false, error: 'forbidden' }, 403);
	}

	const declared = Number(request.headers.get('content-length') || 0);
	if (declared > UPLOAD_MAX_BODY) return jsonResponse({ ok: false, error: 'too-big' }, 413);

	let text;
	try {
		text = await request.text();
	} catch {
		return jsonResponse({ ok: false, error: 'bad-request' }, 400);
	}
	if (text.length > UPLOAD_MAX_BODY) return jsonResponse({ ok: false, error: 'too-big' }, 413);

	let payload;
	try {
		payload = JSON.parse(text);
	} catch {
		return jsonResponse({ ok: false, error: 'bad-request' }, 400);
	}
	// 필요한 필드만 골라 보낸다(임의 필드가 Apps Script 로 넘어가지 않게). ip 는 서버가 붙인다.
	const body = JSON.stringify({
		action: payload.action === 'check' ? 'check' : '', // 'check' = 키만 확인(저장 없음)
		key: String(payload.key ?? ''),
		// 종류(town|org|prs|evt)와 시트 ID — 형식이 맞지 않으면 빈 값으로 보내 Apps Script 가 거절하게 한다
		kind: ['town', 'org', 'prs', 'evt'].includes(payload.kind) ? payload.kind : '',
		id: /^\w{1,12}$/.test(String(payload.id ?? '')) ? String(payload.id) : '',
		credit: String(payload.credit ?? ''),
		data: String(payload.data ?? ''),
		ip: clientIp(request)
	});

	try {
		// Apps Script 는 302 로 결과를 돌려주므로 redirect 를 따라간다(기본값).
		const res = await fetch(UPLOAD_URL, {
			method: 'POST',
			headers: { 'content-type': 'text/plain;charset=utf-8' },
			body
		});
		const out = await res.text();
		return new Response(out, {
			status: res.ok ? 200 : 502,
			headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
		});
	} catch {
		return jsonResponse({ ok: false, error: 'upstream' }, 502);
	}
}
