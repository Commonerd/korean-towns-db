import { escapeHtml, linkify, imageSized } from '$lib/util.js';
import { localized } from '$lib/i18n/translations.js';
import { renderAddressHtml, renderCertaintyGaugeHtml, renderLocationBasisHtml } from './htmlBits.js';
import { t, typeLabel } from '$lib/i18n/store.svelte.js';
import { getUploadKey } from '$lib/upload.js';
import { photoKind } from '$lib/data/photoKeys.js';

/* 팝업 HTML 생성 (기존 attachPopupAndEvents 의 popupContent 이식)
   AI 해설 버튼은 전역 함수 대신 data-ai-id 로 위임 처리한다. */
export function buildPopupHtml(item, rawData, locale = 'ko') {
	/* 표시 이름·설명은 해당 언어로. 관계 매칭은 한국어 원문(d.relatedTown 등)으로 한다. */
	const dispName = (n) => localized(n, 'name', locale);
	let extraMetaHtml = '';
	if (item.type === '조직' && item.orgType) {
		extraMetaHtml += `<span class="chip" style="background:#eff6ff; color:#1e40af; border-color:#bfdbfe;"><i class="fa-solid fa-tag"></i> ${escapeHtml(
			item.orgType
		)}</span>`;
	}
	if (item.type === '인물') {
		if (item.nationality)
			extraMetaHtml += `<span class="chip" style="background:#f0fdf4; color:#166534; border-color:#bbf7d0;"><i class="fa-solid fa-flag"></i> ${escapeHtml(
				item.nationality
			)}</span>`;
		if (item.job)
			extraMetaHtml += `<span class="chip" style="background:#fdf4ff; color:#86198f; border-color:#f5d0fe;"><i class="fa-solid fa-briefcase"></i> ${escapeHtml(
				item.job
			)}</span>`;
		if ((item.movements?.length || item.relatedTownIds?.length || 0) > 1)
			extraMetaHtml += `<span class="chip" style="background:#f0fdf4; color:#166534; border-color:#bbf7d0;"><i class="fa-solid fa-route"></i> ${escapeHtml(
				t('popup.movement')
			)}</span>`;
	}
	if (item.type === '사건' && item.eventType) {
		extraMetaHtml += `<span class="chip" style="background:#faf5ff; color:#6b21a8; border-color:#e9d5ff;"><i class="fa-solid fa-bolt"></i> ${escapeHtml(
			item.eventType
		)}</span>`;
	}

	let relationsHtml = '';
	if (item.type === '마을') {
		const subOrgs = rawData.filter((d) => d.type === '조직' && d.relatedTownId === item.townId);
		const subPers = rawData.filter((d) => d.type === '인물' && d.relatedTownId === item.townId);
		const subEvents = rawData.filter((d) => d.type === '사건' && d.relatedTownId === item.townId);
		if (subOrgs.length)
			relationsHtml += `<div class="text-[11px] text-blue-700 mt-1"><b><i class="fa-solid fa-users"></i> ${t('popup.relatedOrgs')}(${subOrgs.length}):</b> ${escapeHtml(
				subOrgs.map(dispName).join(', ')
			)}</div>`;
		if (subPers.length)
			relationsHtml += `<div class="text-[11px] text-green-700 mt-0.5"><b><i class="fa-solid fa-user"></i> ${t('popup.relatedPersons')}(${subPers.length}):</b> ${escapeHtml(
				subPers.map(dispName).join(', ')
			)}</div>`;
		if (subEvents.length)
			relationsHtml += `<div class="text-[11px] text-purple-700 mt-0.5"><b><i class="fa-solid fa-bolt"></i> ${typeLabel('사건')}(${subEvents.length}):</b> ${escapeHtml(
				subEvents.map(dispName).join(', ')
			)}</div>`;
	}

	// 사건의 관련 대상(마을·조직·인물, 쉼표 다중값 허용)
	let eventRelationsHtml = '';
	if (item.type === '사건') {
		if (item.relatedPerson)
			eventRelationsHtml += `<div class="text-[11px] text-green-700 mb-1"><i class="fa-solid fa-user"></i> ${t('popup.relatedPersons')}: ${escapeHtml(
				item.relatedPerson
			)}</div>`;
		if (item.relatedOrg)
			eventRelationsHtml += `<div class="text-[11px] text-blue-700 mb-1"><i class="fa-solid fa-users"></i> ${t('popup.relatedOrgs')}: ${escapeHtml(
				item.relatedOrg
			)}</div>`;
		const towns = item.relatedTownAll || item.relatedTown;
		if (towns)
			eventRelationsHtml += `<div class="text-[11px] text-orange-700 mb-1"><i class="fa-solid fa-house-chimney"></i> ${t('popup.relatedTowns')}: ${escapeHtml(
				towns
			)}</div>`;
	}

	const addressHtml = renderAddressHtml(item);
	const uncertaintyHtml = renderCertaintyGaugeHtml(item);
	const locationBasisHtml = renderLocationBasisHtml(item);

	const photoHtml = item.image
		? `<figure class="popup-photo">
				<img src="${escapeHtml(imageSized(item.image, 480))}" alt="${escapeHtml(dispName(item))}" loading="lazy" decoding="async" onerror="this.closest('figure').remove()">
				${item.imageCredit ? `<figcaption>${escapeHtml(t('common.photo'))}: ${linkify(item.imageCredit)}</figcaption>` : ''}
			</figure>`
		: '';

	/* 팝업에서도 사진을 등록할 수 있다(마을·조직·인물·사건 공통). 이 브라우저에 업로드 키가 저장돼 있으면(한 번 성공한 적이 있으면)
	   키 칸 없이 바로, 없으면 키 입력 칸이 함께 나온다. 키는 서버(Apps Script)가 검사하므로 여기서 보이는 것만으로는
	   아무 권한도 생기지 않는다. 실제 전송은 controller 의 data-upload-submit 위임 핸들러가 한다. */
	const hasKey = Boolean(getUploadKey());
	const kind = photoKind(item.type);
	const uploadHtml =
		kind && item.externalId
			? `<details class="popup-upload" data-kind="${kind}" data-id="${escapeHtml(item.externalId)}">
				<summary><i class="fa-solid fa-camera"></i> ${escapeHtml(t('upload.popupToggle'))}</summary>
				${hasKey ? '' : `<input type="password" class="pu-key" autocomplete="off" placeholder="${escapeHtml(t('upload.key'))}">
				<button type="button" class="pu-savekey" data-upload-savekey>${escapeHtml(t('upload.saveKey'))}</button>`}
				<input type="file" class="pu-file" accept="image/jpeg,image/png,image/webp">
				<input type="text" class="pu-credit" maxlength="300" placeholder="${escapeHtml(t('upload.creditPh'))}">
				<button type="button" data-upload-submit>${escapeHtml(t('upload.submit'))}</button>
				<div class="pu-msg" role="status"></div>
			</details>`
			: '';

	return `
		<div class="custom-popup max-w-[320px]">
			${photoHtml}
			<div class="text-[10px] text-slate-500 mb-1">${
				item.type === '마을' ? typeLabel('마을', item.settlementType) : typeLabel(item.type)
			}${item.relatedTown && item.type !== '사건' ? ` · ${t('popup.affil')}: ${escapeHtml(item.relatedTown)}` : ''}</div>
			<div class="title">${escapeHtml(dispName(item))}</div>
			<div class="meta"><i class="fa-regular fa-clock"></i> ${escapeHtml(item.founded || t('common.unknown'))} ~ ${escapeHtml(
				item.dissolved || t('common.unknown')
			)}</div>
			<div class="mb-2">${extraMetaHtml}</div>
			${addressHtml}
			<div class="desc mb-2">${
				escapeHtml(localized(item, 'description', locale)) || `<span class="italic text-slate-400">${t('common.noDescription')}</span>`
			}</div>
			${uncertaintyHtml}
			${locationBasisHtml}
			${
				item.relatedOrg && item.type !== '사건'
					? `<div class="text-[11px] text-purple-700 mb-1"><i class="fa-solid fa-sitemap"></i> ${t('popup.orgOf')}: ${escapeHtml(
							item.relatedOrg
						)}</div>`
					: ''
			}
			${
				item.type === '인물' && (item.movements?.length || item.relatedTownIds?.length || 0) > 1
					? `<div class="text-[11px] text-green-700 mb-1"><i class="fa-solid fa-route"></i> ${t('popup.movement')}: ${escapeHtml(
						item.movements?.map((movement) => `${movement.townName || movement.townId}${movement.startYear ? ` (${movement.startYear}${movement.endYear ? `–${movement.endYear}` : ''})` : ''}`).join(' → ') || item.relatedTownAll || item.relatedTown
					)} </div>`
					: ''
			}
			${eventRelationsHtml}
			${relationsHtml}
			${uploadHtml}
			<div class="text-[10px] text-slate-400 border-t pt-2 mt-2 flex flex-col gap-2">
				<div class="break-words overflow-hidden">
					<strong>${t('popup.source')}:</strong> ${item.source ? linkify(item.source) : escapeHtml(t('popup.selfResearch'))}<br>
					<strong>${t('popup.author')}:</strong> ${escapeHtml(item.author || t('popup.researchTeam'))}${
						item.updater
							? `<br><strong>${t('popup.updater')}:</strong> ${escapeHtml(item.updater)}`
							: ''
					}${
						item.changeNote
							? `<br><strong>${t('popup.changeNote')}:</strong> ${escapeHtml(item.changeNote)}`
							: ''
					}
				</div>
				<button data-ai-id="${item.id}" class="w-full bg-purple-50 text-purple-700 hover:bg-purple-100 px-2 py-1.5 rounded text-[10px] border border-purple-200 transition-colors flex-shrink-0">
					<i class="fa-solid fa-wand-magic-sparkles"></i> ${t('sidebar.aiExplain')}
				</button>
			</div>
		</div>
	`;
}
