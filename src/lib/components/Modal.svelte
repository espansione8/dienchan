<script lang="ts">
	import { scale } from 'svelte/transition';
	import { quintOut } from 'svelte/easing';
	let {
		isOpen = $bindable(false), // custom Dienchan, default use $bindable(false)
		native = false, // use showModal(): browser focus trap + inert background
		header = '',
		headerBg = 'bg-primary',
		children,
		footer = '',
		footerColor = 'text-error',
		cssClass = ''
	} = $props();
	let modalCSS = $derived(`modal-box bg-white p-0 ${cssClass}`);
	let headerCSS = $derived(`${headerBg} p-5 rounded-t-lg`);
	let footerCSS = $derived(`${footerColor} pb-3 px-3`);
	let dialogEl = $state<HTMLDialogElement | undefined>(undefined);

	//////// INSTRUCTIONS

	// import Modal from '$lib/components/Modal.svelte';

	// SHORT version
	// <Modal isOpen={isModal}> HTML HERE </Modal>

	// LONG version
	// <Modal
	// isOpen={isModal}
	// header="modal title"     // optional / default ''
	// headerBg=""              // optional / default bg-primary
	// footer="modal footer"    // optional / default ''
	// footerColor=""           // optional / default text-error
	// cssClass = ''=""         // optional / default ''
	// >
	// <button
	// 	class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2"
	// 	onclick={() => (isModal = false)}>✕</button
	// >
	// CONTENT HERE
	// </Modal>

	////////

	$effect(() => {
		if (!native || !dialogEl) return;
		if (isOpen && !dialogEl.open) dialogEl.showModal();
		else if (!isOpen && dialogEl.open) dialogEl.close();
	});

	// showModal() makes the page inert but Chromium still lets Tab leave the
	// dialog, so wrap Tab/Shift+Tab on the dialog's own first/last control.
	const trapTab = (event: KeyboardEvent) => {
		if (!native || event.key !== 'Tab') return;
		const dialog = event.currentTarget as HTMLDialogElement;
		const focusables = [...dialog.querySelectorAll<HTMLElement>(
			'input:not([disabled]), button:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
		)].filter((element) => element.getClientRects().length > 0);
		if (focusables.length === 0) return;
		const first = focusables[0];
		const last = focusables[focusables.length - 1];
		const active = document.activeElement;
		if (event.shiftKey && (active === first || active === dialog)) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
			event.preventDefault();
			first.focus();
		}
	};
</script>

<dialog
	id="modal"
	bind:this={dialogEl}
	class="modal"
	class:modal-open={isOpen}
	onkeydown={trapTab}
	oncancel={(event) => native && event.preventDefault()}
>
	<div
		class={modalCSS}
		in:scale|local={{ start: 0.9, duration: 400, easing: quintOut }}
		out:scale|local={{ start: 0.9, duration: 200, easing: quintOut }}
	>
		<!-- <button
			class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2"
			onclick={() => (isOpen = false)}>✕</button
		> -->
		<!-- header -->
		<div class={headerCSS}>
			<h2 class="text-2xl font-semibold text-white mb-1">
				{header}
			</h2>
		</div>
		<div class="container mx-auto">
			{@render children()}
		</div>
		<!-- <div class="divider divider-primary"></div>
		<div class={footerCSS}>
			{footer}
		</div> -->
	</div>
</dialog>
