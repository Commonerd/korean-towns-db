<script>
	/* 사진 등록 폼(상세페이지 — 마을·조직·인물·사건 공통) — 업로드 키를 가진 사람만 올릴 수 있다.
	   축소·전송·키 저장은 $lib/upload.js 가 한다(지도 팝업과 공용). */
	import { getUploadKey, clearUploadKey, uploadPhoto, saveKeyOnly } from '$lib/upload.js';

	let { kind, id, tr } = $props();

	let key = $state('');
	let keySaved = $state(false); // 이 브라우저에 저장된 키가 있는지
	let credit = $state('');
	let file = $state(null);
	let busy = $state(false);
	let message = $state('');
	let ok = $state(false);
	let previewUrl = $state('');

	/* 키는 한 번 성공하면 이 브라우저(localStorage)에 남겨 다음부터 자동으로 채운다.
	   공용 PC 를 위해 아래 "저장된 키 지우기" 로 직접 지울 수 있다. */
	$effect(() => {
		const saved = getUploadKey();
		if (saved) {
			key = saved;
			keySaved = true;
		}
	});

	function forgetKey() {
		clearUploadKey();
		key = '';
		keySaved = false;
	}

	async function saveKey() {
		if (busy) return;
		ok = false;
		busy = true;
		message = tr('upload.sending');
		const res = await saveKeyOnly(key);
		busy = false;
		if (res.ok) {
			keySaved = true;
			ok = true;
			message = tr('upload.keySaved');
		} else {
			message = tr(`upload.err.${res.error}`) + (res.detail ? ` (${res.detail})` : '');
		}
	}

	function onPick(e) {
		file = e.currentTarget.files?.[0] ?? null;
		message = '';
		ok = false;
	}

	async function submit(e) {
		e.preventDefault();
		if (busy) return;
		ok = false;
		busy = true;
		message = tr('upload.sending');
		const res = await uploadPhoto({ key, kind, id, credit, file });
		busy = false;
		if (res.ok) {
			keySaved = true;
			previewUrl = res.dataUrl;
			ok = true;
			message = tr('upload.done');
			file = null;
			credit = '';
		} else {
			message = tr(`upload.err.${res.error}`) + (res.detail ? ` (${res.detail})` : '');
		}
	}
</script>

<details class="upload-box">
	<summary>{tr('upload.toggle')}</summary>
	<form onsubmit={submit}>
		<label>
			<span>{tr('upload.key')}</span>
			<input type="password" bind:value={key} autocomplete="off" required />
			{#if keySaved}
				<button type="button" class="link" onclick={forgetKey}>{tr('upload.forget')}</button>
			{:else}
				<button type="button" class="link" onclick={saveKey} disabled={busy}>{tr('upload.saveKey')}</button>
			{/if}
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
	button.link {
		justify-self: start;
		padding: 0;
		background: none;
		color: var(--ink-faint);
		text-decoration: underline;
		font-size: 12px;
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
