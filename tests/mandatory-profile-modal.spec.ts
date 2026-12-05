// tests/mandatory-profile-modal.spec.ts
// Focused E2E/API coverage for the mandatory post-login profile modal.
// Needs a local scratch MongoDB and the same SALT used by the built app, e.g.:
//   MONGO_URI=mongodb://127.0.0.1:27114/dienchan_e2e SALT=e2e-salt \
//   BASE_URL=http://localhost:4173 PUBLIC_BASE_URL=http://localhost:4173 \
//   npx playwright test tests/mandatory-profile-modal.spec.ts
// The test refuses to seed unless MONGO_URI points at localhost.
import { test, expect } from '@playwright/test';
import mongoose from 'mongoose';
import { createHash } from 'node:crypto';

const MONGO_URI = process.env.MONGO_URI ?? '';
const SALT = process.env.SALT ?? '';
const LOCAL_MONGO = /^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(MONGO_URI);
const canRun = LOCAL_MONGO && SALT.length > 0;

const PASSWORD = 'e2e-modal-pass';
const RUN_ID = Date.now().toString(36);
const USER_ID = `e2e-modal-${RUN_ID}`;
const EMAIL = `${USER_ID}@example.test`;

let users: ReturnType<typeof mongoose.connection.collection>;

const hash = (value: string) => createHash('sha256').update(SALT + value, 'utf8').digest('hex');

test.skip(!canRun, 'Set MONGO_URI to a local scratch DB and SALT to the app salt');

test.beforeAll(async () => {
	if (!canRun) return;
	await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10_000 });
	users = mongoose.connection.collection('users');
	await users.updateOne(
		{ userId: USER_ID },
		{
			$set: {
				userId: USER_ID,
				name: 'E2E',
				surname: 'Modal',
				email: EMAIL,
				password: hash(PASSWORD),
				status: 'enabled',
				level: 'user',
				birthdate: null,
				fiscalCode: null,
				cookieId: null,
				pointsBalance: 0,
				membership: {
					senior: null,
					membershipLevel: 'Socio ordinario',
					membershipSignUp: new Date(),
					membershipActivation: new Date(),
					membershipExpiry: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
					membershipStatus: true
				},
				insurance: { insuranceDate: null, insuranceExpiry: null, insuranceStatus: false },
				card: { cardId: null, cardCode: null, cardActivation: null, cardExpiry: null, cardStatus: false },
				pointsHistory: [],
				trainingHistory: [],
				userCart: [],
				userWishList: [],
				documentPageArray: [],
				courseJoined: [],
				docModifyArray: [],
				uploadfiles: [],
				county: []
			}
		},
		{ upsert: true }
	);
});

test.beforeEach(async () => {
	if (!canRun) return;
	await users.updateOne({ userId: USER_ID }, { $set: { birthdate: null, fiscalCode: null } });
});

test.afterAll(async () => {
	if (!canRun || mongoose.connection.readyState !== 1) return;
	await users.deleteOne({ userId: USER_ID });
	await mongoose.disconnect();
});

test('complete-profile rejects anonymous and invalid payloads', async ({ request }) => {
	const endpoint = '/api/user/complete-profile';
	const validCode = 'RSSMRA90A01H501U';

	const anonymous = await request.post(endpoint, {
		data: { birthdate: '1990-01-01', fiscalCode: validCode }
	});
	expect(anonymous.status()).toBe(401);
	expect(await anonymous.json()).toMatchObject({ success: false, message: 'Non autenticato' });

	const login = await request.post('/login?/login', {
		headers: { 'x-sveltekit-action': 'true' },
		form: { loginEmail: EMAIL, loginPassword: PASSWORD, rememberMe: 'on' }
	});
	expect(login.status()).toBe(200);

	const cases = [
		{
			payload: { birthdate: '1990-01-01', fiscalCode: 'ABC123' },
			message: 'Codice fiscale non valido: servono 16 caratteri alfanumerici'
		},
		{
			payload: { birthdate: '1990-13-01', fiscalCode: validCode },
			message: 'Data di nascita non valida'
		},
		{
			payload: { birthdate: '2999-01-01', fiscalCode: validCode },
			message: 'Data di nascita non valida'
		}
	];

	for (const { payload, message } of cases) {
		const response = await request.post(endpoint, { data: payload });
		expect(response.status()).toBe(400);
		expect(await response.json()).toMatchObject({ success: false, message });
	}

	const saved = await users.findOne({ userId: USER_ID });
	expect(saved?.birthdate ?? null).toBeNull();
	expect(saved?.fiscalCode ?? null).toBeNull();
});

test('day field is focused when /profile-area is loaded directly or reloaded', async ({ page }) => {
	const login = await page.request.post('/login?/login', {
		headers: { 'x-sveltekit-action': 'true' },
		form: { loginEmail: EMAIL, loginPassword: PASSWORD, rememberMe: 'on' }
	});
	expect(login.status()).toBe(200);

	// Both paths must be full document loads, not SvelteKit client-side
	// navigation; the navigation type assertion guards that distinction.
	const navigationType = () =>
		page.evaluate(
			() =>
				(
					performance.getEntriesByType('navigation')[0] as
						| PerformanceNavigationTiming
						| undefined
				)?.type
		);

	await page.goto('/profile-area');
	expect(await navigationType()).toBe('navigate');

	const dialog = page.locator('dialog.modal[open]');
	const day = dialog.locator('input[name="day"]');
	await expect(dialog).toBeVisible();
	await expect(day).toBeFocused();

	await page.reload();
	expect(await navigationType()).toBe('reload');
	await expect(dialog).toBeVisible();
	await expect(day).toBeFocused();
});

test('focus is trapped, ESC does not close, and save succeeds', async ({ page }) => {
	await page.goto('/login');
	await page.locator('#login-email').fill(EMAIL);
	await page.locator('#login-password').fill(PASSWORD);
	await Promise.all([
		page.waitForURL('**/profile-area'),
		page.locator('form[action="?/login"] button[type="submit"]').click()
	]);

	const dialog = page.locator('dialog.modal[open]');
	await expect(dialog).toBeVisible();

	const day = dialog.locator('input[name="day"]');
	const month = dialog.locator('input[name="month"]');
	const year = dialog.locator('input[name="year"]');
	const fiscalCode = dialog.locator('input[name="fiscalCode"]');
	const salva = dialog.getByRole('button', { name: 'Salva' });
	const chiudi = dialog.getByRole('button', { name: 'Chiudi' });

	// The layout must focus the day field after the login navigation; SvelteKit's
	// focus reset would otherwise leave focus on <body>.
	await expect(day).toBeFocused();

	// The native modal must make the navbar unreachable by keyboard focus.
	await page.evaluate(() => (document.querySelector('nav a') as HTMLElement | null)?.focus());
	await expect(day).toBeFocused();

	await page.keyboard.press('Shift+Tab');
	await expect(chiudi).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(day).toBeFocused();

	for (const field of [month, year, fiscalCode, salva, chiudi]) {
		await page.keyboard.press('Tab');
		await expect(field).toBeFocused();
	}
	await page.keyboard.press('Tab');
	await expect(day).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(dialog).toBeVisible();

	await day.fill('12');
	await month.fill('3');
	await year.fill('1985');
	await fiscalCode.fill('RSSMRA85C12H501U');

	const responsePromise = page.waitForResponse(
		(response) =>
			response.url().endsWith('/api/user/complete-profile') &&
			response.request().method() === 'POST'
	);
	await salva.click();
	const response = await responsePromise;
	expect(response.status()).toBe(200);

	await expect(dialog).toHaveCount(0);

	const saved = (await users.findOne({ userId: USER_ID })) as {
		birthdate?: string;
		fiscalCode?: string;
	} | null;
	expect(saved?.birthdate).toBe('1985-03-12');
	expect(saved?.fiscalCode).toBe('RSSMRA85C12H501U');

	const pageModal = page
		.locator('dialog.modal.modal-open')
		.filter({ hasText: 'Completa il tuo profilo' });
	await expect(pageModal).toBeVisible();
	await pageModal.getByRole('button', { name: 'Chiudi' }).click();
	await expect(page.locator('.modal.modal-open')).toHaveCount(0);

	await page.evaluate(() => (document.querySelector('nav a') as HTMLElement | null)?.focus());
	await expect(page.locator('nav a').first()).toBeFocused();
});

test('Chiudi dismisses the modal until the next full load', async ({ page }) => {
	const login = await page.request.post('/login?/login', {
		headers: { 'x-sveltekit-action': 'true' },
		form: { loginEmail: EMAIL, loginPassword: PASSWORD, rememberMe: 'on' }
	});
	expect(login.status()).toBe(200);

	await page.goto('/profile-area');
	const dialog = page.locator('dialog.modal[open]');
	await expect(dialog).toBeVisible();

	await dialog.getByRole('button', { name: 'Chiudi' }).click();
	await expect(dialog).toHaveCount(0);

	// Dismissed for this navigation only: the reminder comes back on a full load.
	await page.reload();
	await expect(page.locator('dialog.modal[open]')).toBeVisible();
});
