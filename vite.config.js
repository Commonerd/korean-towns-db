import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
	/* 로컬 dev 서버에는 Vercel middleware 가 없어 /upload 가 404 다.
	   UPLOAD_DEV_PROXY(예: http://localhost:8787)를 .env 에 두면 그 주소로 넘겨 업로드를 시험할 수 있다. */
	const env = loadEnv(mode, process.cwd(), '');
	return {
		plugins: [tailwindcss(), sveltekit()],
		server: env.UPLOAD_DEV_PROXY
			? { proxy: { '/upload': { target: env.UPLOAD_DEV_PROXY, changeOrigin: true } } }
			: {}
	};
});
