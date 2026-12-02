/* ====== 마을 사진 변환 스크립트 ======
   사용법:  npm run images                 (원본 폴더 기본값: images-src/towns)
            npm run images -- <원본폴더>

   1) 원본 폴더의 `<town_id>.(jpg|jpeg|png|webp|avif|tif|tiff)` 를 읽어
   2) 가로 최대 1200px · WebP · 150KB 이하로 줄여 static/images/towns/<town_id>.webp 에 쓰고
   3) static/images/towns/ 에 실제로 있는 파일 목록으로 src/lib/data/townImages.js 를 다시 만든다.

   - 원본은 저장소에 넣지 않는다(images-src/ 는 .gitignore). 최적화된 결과만 커밋한다.
   - 파일 이름은 slug 가 아니라 town_id — 마을 이름이 바뀌어도 사진 연결이 끊기지 않는다.
   - 사진을 빼려면 static/images/towns/<town_id>.webp 를 지우고 다시 실행한다.
   - 이미 변환된 파일은 원본이 더 새로울 때만 다시 만든다. */
import { readdir, mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.resolve(ROOT, process.argv[2] || 'images-src/towns');
const OUT = path.join(ROOT, 'static/images/towns');
const MANIFEST = path.join(ROOT, 'src/lib/data/townImages.js');

const MAX_WIDTH = 1200;
const MAX_BYTES = 150 * 1024;
const QUALITIES = [80, 72, 64, 56, 48];
const INPUT_EXT = /\.(jpe?g|png|webp|avif|tiff?)$/i;

async function mtime(file) {
	try {
		return (await stat(file)).mtimeMs;
	} catch {
		return 0;
	}
}

async function convert(srcFile, outFile) {
	const base = sharp(srcFile).rotate().resize({ width: MAX_WIDTH, withoutEnlargement: true });
	let buf;
	for (const quality of QUALITIES) {
		buf = await base.clone().webp({ quality }).toBuffer();
		if (buf.length <= MAX_BYTES) break;
	}
	await writeFile(outFile, buf);
	return buf.length;
}

async function main() {
	await mkdir(OUT, { recursive: true });

	let srcFiles = [];
	try {
		srcFiles = (await readdir(SRC)).filter((f) => INPUT_EXT.test(f));
	} catch {
		console.log(`원본 폴더가 없습니다: ${path.relative(ROOT, SRC)} — 매니페스트만 다시 만듭니다.`);
	}

	let converted = 0;
	for (const file of srcFiles) {
		const id = path.parse(file).name.trim();
		if (!/^\d+$/.test(id)) {
			console.warn(`건너뜀: ${file} (파일 이름은 town_id 숫자여야 합니다)`);
			continue;
		}
		const srcFile = path.join(SRC, file);
		const outFile = path.join(OUT, `${id}.webp`);
		if ((await mtime(outFile)) >= (await mtime(srcFile))) continue;

		const bytes = await convert(srcFile, outFile);
		converted += 1;
		const warn = bytes > MAX_BYTES ? '  ⚠️ 150KB 초과(최저 화질로도 큼)' : '';
		console.log(`변환: ${file} → ${id}.webp (${Math.round(bytes / 1024)}KB)${warn}`);
	}

	const ids = (await readdir(OUT))
		.filter((f) => /^\d+\.webp$/.test(f))
		.map((f) => f.replace('.webp', ''))
		.sort((a, b) => Number(a) - Number(b));

	await writeFile(
		MANIFEST,
		`/* 자동 생성 파일 — 직접 고치지 말고 \`npm run images\` 로 다시 만든다.
   static/images/towns/<town_id>.webp 가 있는 마을의 town_id 목록. */
export const TOWN_IMAGE_IDS = new Set(${JSON.stringify(ids)});
`
	);

	console.log(`완료: 새로 변환 ${converted}건 · 사진 있는 마을 총 ${ids.length}곳`);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
