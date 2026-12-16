<script>
	/* 마을 사진 등록 폼 — 업로드 키를 가진 사람만 올릴 수 있다.
	   브라우저에서 줄여(긴 변 1600px·JPEG) 같은 오리진의 /upload 로 보내면, 루트 middleware.js 가
	   Apps Script(upload-image.gs.js)로 중계한다. 키 검사·검증·시트 기록은 전부 서버(Apps Script)가 한다.
	   여기의 검사는 사용자에게 빨리 알려 주기 위한 것일 뿐 보안 장치가 아니다. */
	let { townId, tr } = $props();

	const MAX_SIDE = 1600;
	const TARGET_BYTES = 1.2 * 1024 * 1024;
	const KEY_STORE = 'ktdb-upload-key';

	let key = $state('');
	let credit = $state('');
	let file = $state(null);
	let busy = $state(false);
	let message = $state('');
	let ok = $state(false);
	let previewUrl = $state('');

	$effect(() => {
		try {
			const saved = sessionStorage.getItem(KEY_STORE);
			if (saved) key = saved;
		} catch {
			/* 저장소가 막혀 있으면 매번 입력 */
		}
	});

	function onPick(e) {
		file = e.currentTarget.files?.[0] ?? null;
		message = '';
		ok = false;
	}

	/* 사진을 줄여 JPEG base64(접두어 없는 순수 데이터)로 만든다. */
	async function shrink(f) {
		const bitmap = await createImageBitmap(f);
		const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
		const w = Math.max(1, Math.round(bitmap.width * scale));
		const h = Math.max(1, Math.round(bitmap.height * scale));
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d');
		ctx.fillStyle = '#ffffff'; // 투명 PNG 를 JPEG 로 바꿀 때 검게 되지 않도록
		ctx.fillRect(0, 0, w, h);
		ctx.drawImage(bitmap, 0, 0, w, h);
		bitmap.close?.();

		let blob = null;
		for (const q of [0.86, 0.74, 0.62, 0.5]) {
			blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));
			if (blob && blob.size <= TARGET_BYTES) break;
		}
		if (!blob) throw new Error('encode');
		const dataUrl = await new Promise((res, rej) => {
			const r = new FileReader();
			r.onload = () => res(r.result);
			r.onerror = rej;
			r.readAsDataURL(blob);
		});
		return { data: String(dataUrl).split(',')[1], dataUrl };
	}

	async function submit(e) {
		e.preventDefault();
		if (busy) return;
		ok = false;
		if (!key.trim()) return fail('bad-key');
		if (!file) return fail('bad-image');
		if (!credit.trim()) return fail('no-credit');

		busy = true;
		message = tr('upload.sending');
		try {
			const { data, dataUrl } = await shrink(file);
			const res = await fetch('/upload', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ key: key.trim(), townId, credit: credit.trim(), data })
			});
			let out = null;
			try {
				out = await res.json();
			} catch {
				/* JSON 이 아니면 아래에서 other 로 처리 */
			}
			if (out?.ok) {
				try {
					sessionStorage.setItem(KEY_STORE, key.trim());
				} catch {
					/* 무시 */
				}
				previewUrl = dataUrl;
				ok = true;
				message = tr('upload.done');
				file = null;
				credit = '';
			} else {
				fail(out?.error || 'other');
			}
		} catch {
			fail('bad-image');
		} finally {
			busy = false;
		}
	}

	function fail(code) {
		ok = false;
		const known = ['bad-key', 'locked', 'too-big', 'bad-image', 'no-credit', 'not-configured'];
		message = tr(`upload.err.${known.includes(code) ? code : 'other'}`);
	}
</script>

<details class="upload-box">
	<summary>{tr('upload.toggle')}</summary>
	<form onsubmit={submit}>
		<label>
			<span>{tr('upload.key')}</span>
			<input type="password" bind:value={key} autocomplete="off" required />
		</label>
		<label>
			<span>{tr('upload.file')}</span>
			<input type="file" accept="image/jpeg,image/png,image/webp" onchange={onPick} required />
		</label>
		<label>
			<span>{tr('upload.credit')}</span>
			<input type="text" bind:value={credit} placeholder={tr('upload.creditPh')} maxlength="300" required />
		</label>
		<button type="submit" disabled={busy}>{busy ? tr('upload.sending') : tr('upload.submit')}</button>
		{#if message}
			<p class="upload-msg" class:ok role="status">{message}</p>
		{/if}
		{#if previewUrl}
			<img class="upload-preview" src={previewUrl} alt="" />
		{/if}
	</form>
</details>

<style>
	.upload-box {
		margin: -12px 0 24px;
		font-size: 13px;
		color: var(--ink-faint);
	}
	summary {
		cursor: pointer;
		display: inline-block;
		padding: 4px 0;
	}
	form {
		display: grid;
		gap: 10px;
		max-width: 420px;
		margin-top: 8px;
		padding: 14px;
		border: 1px solid var(--line);
		border-radius: 10px;
	}
	label {
		display: grid;
		gap: 4px;
	}
	input[type='password'],
	input[type='text'] {
		padding: 7px 9px;
		border: 1px solid var(--line);
		border-radius: 6px;
		font: inherit;
		color: var(--ink);
		background: transparent;
	}
	button {
		justify-self: start;
		padding: 7px 16px;
		border: 0;
		border-radius: 6px;
		background: var(--navy-deep);
		color: #fff;
		font: inherit;
		cursor: pointer;
	}
	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.upload-msg {
		margin: 0;
		color: #b91c1c;
	}
	.upload-msg.ok {
		color: #14532d;
	}
	.upload-preview {
		max-width: 100%;
		max-height: 200px;
		border-radius: 8px;
		object-fit: cover;
	}
</style>
