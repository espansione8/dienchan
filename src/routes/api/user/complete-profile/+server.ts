// src/routes/api/user/complete-profile/+server.ts
import { json } from '@sveltejs/kit';
import { APIKEY } from '$env/static/private';
import type { RequestHandler } from '@sveltejs/kit';
import { isRealBirthdate } from '$lib/server/validation';

// Profile completion modal (src/routes/(app)/+layout.svelte, dismissable per load): saves
// the signed-in user's birthdate and fiscal code. Only the session user is touched.

export const POST: RequestHandler = async ({ request, locals, fetch }) => {
	if (!locals.auth || !locals.user) {
		return json({ success: false, message: 'Non autenticato' }, { status: 401 });
	}
	const userId = locals.user.userId;

	let body: { birthdate?: string; fiscalCode?: string };
	try {
		body = await request.json();
	} catch {
		return json({ success: false, message: 'Richiesta non valida' }, { status: 400 });
	}

	const fiscalCode = (body.fiscalCode ?? '').trim().toUpperCase();
	const birthdate = (body.birthdate ?? '').trim();

	if (!/^[A-Z0-9]{16}$/.test(fiscalCode)) {
		return json(
			{ success: false, message: 'Codice fiscale non valido: servono 16 caratteri alfanumerici' },
			{ status: 400 }
		);
	}
	if (!isRealBirthdate(birthdate)) {
		return json({ success: false, message: 'Data di nascita non valida' }, { status: 400 });
	}

	try {
		const res = await fetch('/api/mongo/update', {
			method: 'POST',
			body: JSON.stringify({
				apiKey: APIKEY,
				schema: 'user',
				query: { userId },
				update: { $set: { birthdate, fiscalCode } },
				options: { upsert: false },
				multi: false
			}),
			headers: {
				'Content-Type': 'application/json'
			}
		});
		if (!res.ok) {
			console.error('complete-profile update failed', res.status, await res.text());
			return json({ success: false, message: 'Errore durante il salvataggio' }, { status: 500 });
		}
		return json({ success: true, message: 'Dati salvati' });
	} catch (err) {
		console.error('complete-profile update failed', err);
		return json({ success: false, message: 'Errore durante il salvataggio' }, { status: 500 });
	}
};
