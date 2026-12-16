import { error } from '@sveltejs/kit';
import { loadNodeIndex } from '$lib/server/nodes.js';
import { loadPhotos } from '$lib/server/photos.js';

export const prerender = true;
// 루트 레이아웃의 trailingSlash:'always' 가 파일형 엔드포인트에 붙지 않도록 명시 (nodes.geojson 참고)
export const trailingSlash = 'never';

/* 시트 `images` 탭에서 복원한 사진(마을·조직·인물·사건). 파일 이름은 `<종류>-<ID>-<해시8자리>`. */
export async function entries() {
	const { nodes } = await loadNodeIndex();
	return nodes
		.map((n) => n.image?.match(/^\/photos\/([\w-]+)\.jpg$/)?.[1])
		.filter(Boolean)
		.map((name) => ({ name }));
}

export async function GET({ params }) {
	const m = params.name.match(/^((?:town|org|prs|evt)-\w+)-([0-9a-f]{8})$/);
	if (!m) error(404, 'not found');
	const photo = (await loadPhotos()).get(m[1]);
	if (!photo || photo.hash !== m[2]) error(404, 'not found');
	return new Response(photo.bytes, {
		headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' }
	});
}
