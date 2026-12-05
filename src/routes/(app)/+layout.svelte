<!-- // src/routes/(app)/+layout.svelte -->
<script lang="ts">
	import '../../app.css';
	import { page } from '$app/state';
	// import { navigating } from '$app/state';
	// import { expoOut } from 'svelte/easing';
	// import { slide } from 'svelte/transition';
	import { afterNavigate, invalidateAll } from '$app/navigation';
	import Navbar from '$lib/components/Navbar.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import Modal from '$lib/components/Modal.svelte';

	let { children } = $props();
	let { user, auth } = $derived(page.data);

	// Post-login completion: signed-in users missing birthdate or fiscal code get this
	// modal; "Chiudi" dismisses it and it comes back on the next full load until
	// both are saved.
	const needsProfile = $derived(!!user && (!user.birthdate || !user.fiscalCode));
	let profileModal = $state(true);
	let day = $state<number | undefined>(undefined);
	let dayEl = $state<HTMLInputElement | undefined>(undefined);
	let month = $state<number | undefined>(undefined);
	let year = $state<number | undefined>(undefined);
	let fiscalCode = $state('');
	let saving = $state(false);
	let error = $state('');

	const saveProfile = async (event: SubmitEvent) => {
		event.preventDefault();
		error = '';
		if (!day || !month || !year) {
			error = 'Inserisci giorno, mese e anno di nascita';
			return;
		}
		const birthdate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
		const code = fiscalCode.trim().toUpperCase();
		if (!/^[A-Z0-9]{16}$/.test(code)) {
			error = 'Il codice fiscale deve avere 16 caratteri alfanumerici';
			return;
		}
		saving = true;
		try {
			const res = await fetch('/api/user/complete-profile', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ birthdate, fiscalCode: code })
			});
			const result = await res.json();
			if (!res.ok || !result.success) {
				error = result.message || 'Errore durante il salvataggio';
				return;
			}
			await invalidateAll();
		} catch {
			error = 'Errore di rete, riprova';
		} finally {
			saving = false;
		}
	};

	// SvelteKit resets focus to <body> after a client-side navigation (login
	// uses enhance + goto), and DaisyUI keeps the dialog hidden during its open
	// transition, so focus() is ignored at first: retry until the field takes it.
	afterNavigate(async () => {
		if (!needsProfile || !profileModal) return;
		// 30 frames can be shorter than DaisyUI's ~300ms visibility transition on a
		// high-refresh screen; 120 frames (~2s at 60Hz) outlast it on any display.
		for (let attempt = 0; attempt < 120; attempt++) {
			dayEl?.focus();
			if (document.activeElement === dayEl) return;
			await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
		}
	});
</script>

<!-- {#if navigating} -->
<!-- 
    Loading animation for next page since svelte doesn't show any indicator. 
     - delay 100ms because most page loads are instant, and we don't want to flash 
     - long 12s duration because we don't actually know how long it will take
     - exponential easing so fast loads (>100ms and <1s) still see enough progress,
       while slow networks see it moving for a full 12 seconds
  -->
<!-- <div
		class="fixed w-full top-0 right-0 left-0 h-1 z-50 bg-primary"
		in:slide={{ delay: 100, duration: 12000, axis: 'x', easing: expoOut }}
	></div>
{/if} -->

<div id="top" data-theme="dienchan" class="flex-col flex min-h-screen">
	<Navbar {user} {auth} />

	<main class="grow">
		<!-- <slot /> -->
		{@render children()}
	</main>
	<Footer />

	{#if needsProfile}
		<Modal native bind:isOpen={profileModal} header="Completa i tuoi dati" cssClass="max-w-lg">
			<form class="p-5 flex flex-col gap-4" onsubmit={saveProfile}>
				<p class="text-sm text-base-content/70">
					Per continuare ci servono la tua data di nascita e il codice fiscale.
				</p>
				<fieldset class="form-control w-full">
					<legend class="label-text font-medium mb-2">Data di nascita</legend>
					<div class="grid grid-cols-3 gap-3">
						<label class="flex flex-col gap-1">
							<span class="text-xs">Giorno</span>
							<input
								name="day"
								type="number"
								class="input input-bordered w-full"
								placeholder="GG"
								min="1"
								max="31"
								required
								bind:value={day}
								bind:this={dayEl}
							/>
						</label>
						<label class="flex flex-col gap-1">
							<span class="text-xs">Mese</span>
							<input
								name="month"
								type="number"
								class="input input-bordered w-full"
								placeholder="MM"
								min="1"
								max="12"
								required
								bind:value={month}
							/>
						</label>
						<label class="flex flex-col gap-1">
							<span class="text-xs">Anno</span>
							<input
								name="year"
								type="number"
								class="input input-bordered w-full"
								placeholder="AAAA"
								min="1900"
								max={new Date().getFullYear()}
								required
								bind:value={year}
							/>
						</label>
					</div>
				</fieldset>
				<div class="form-control w-full">
					<label for="fiscalCode" class="label">
						<span class="label-text font-medium">Codice fiscale</span>
					</label>
					<input
						id="fiscalCode"
						name="fiscalCode"
						type="text"
						class="input input-bordered w-full uppercase"
						placeholder="RSSMRA80A01H501U"
						maxlength="16"
						required
						bind:value={fiscalCode}
					/>
				</div>
				{#if error}
					<p class="text-error text-sm">{error}</p>
				{/if}
				<div class="flex gap-2">
					<button class="btn btn-primary flex-1" type="submit" disabled={saving}>
						{saving ? 'Salvataggio...' : 'Salva'}
					</button>
					<button class="btn" type="button" onclick={() => (profileModal = false)}>Chiudi</button>
				</div>
			</form>
		</Modal>
	{/if}
</div>

<style>
	/*
	main {
	}
	*/
</style>
