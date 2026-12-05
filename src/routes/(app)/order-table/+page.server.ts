import type { PageServerLoad, Actions } from './$types'
import { BASE_URL, APIKEY } from '$env/static/private';
import { fail, error } from '@sveltejs/kit';
import { pageAuth } from '$lib/pageAuth';

export const load: PageServerLoad = async ({ fetch, locals, url }) => {
	pageAuth(url.pathname, locals.auth, 'page');

	let getTable = [];
	let getTableNames = [];

	const orderFetch = await fetch(`${BASE_URL}/api/mongo/find`, {
		method: 'POST',
		body: JSON.stringify({
			apiKey: APIKEY,
			schema: 'order', //product | order | user | layout | discount
			query: {},
			projection: { _id: 0, password: 0 },
			// Sort by the order's own date, not by when the row was written: orders recovered from
			// Stripe are inserted now but belong at their payment date, and sorting by createdAt put
			// the whole recovered batch on the first page and pushed the real recent orders off it.
			sort: { orderDate: -1 }, // 1:Sort ascending | -1:Sort descending
			limit: 50,
			skip: 0
		}),
		headers: {
			'Content-Type': 'application/json'
		}
	});

	const userFetch = await fetch(`${BASE_URL}/api/mongo/find`, {
		method: 'POST',
		body: JSON.stringify({
			apiKey: APIKEY,
			schema: 'user', //product | order | user | layout | discount
			query: { status: 'enabled' },
			projection: { _id: 0, userId: 1, surname: 1, name: 1 },
			sort: { surname: 1 },
			limit: 0,
			skip: 0
		}),
		headers: {
			'Content-Type': 'application/json'
		}
	});

	try {

		const [userRes, orderRes] = await Promise.all([
			userFetch,
			orderFetch
		])

		if (userRes.status !== 200 || orderRes.status !== 200) {
			const errorText = `${await userRes.text()} ${await orderRes.text()} `;
			console.error('Promise.all failed', userRes.status, orderRes.status, errorText);
			//return fail(400, { action: 'load', success: false, message: errorText });
			throw error(400, errorText);
		}

		const resGetOrder = await orderRes.json();
		if (resGetOrder.length > 0) {
			// Defensive: these three fields used to be read with no guard, so a single order
			// missing a date or a cart threw here and 500'd the whole page — hiding every other
			// order along with it.
			const shortDate = (value: any) => (value ? String(value).substring(0, 10) : '');

			getTable = resGetOrder.map((obj: any) => {
				const cartSum = Array.isArray(obj.cart)
					? obj.cart.reduce((total: number, item: any) => total + (Number(item?.price) || 0), 0)
					: 0;
				const total = Number(obj.totalValue ?? cartSum);

				return {
					...obj,
					createdAt: shortDate(obj.createdAt),
					orderDate: shortDate(obj.orderDate),
					totalCart: (Number.isFinite(total) ? total : 0).toFixed(2)
				};
			});
		}

		getTableNames = await userRes.json();

	} catch (error) {
		console.log('page fetch error:', error);
		throw error(500, 'Server error');
	}

	return {
		getTable,
		getTableNames,
		auth: locals.auth
	};
}

export const actions: Actions = {
	modify: async ({ request, fetch, locals }) => {
		if (locals.user?.level !== 'admin' && locals.user?.level !== 'superadmin') {
			return fail(403, { action: 'modify', success: false, message: 'Permessi insufficienti' });
		}
		const formData = await request.formData();
		const orderId = formData.get('orderId');
		const userId = formData.get('userId');
		const email = formData.get('email');
		const name = formData.get('name');
		const surname = formData.get('surname');
		const city = formData.get('city');
		const address = formData.get('address');
		const postalCode = formData.get('postalCode');
		const county = formData.get('county');
		const country = formData.get('country');
		const phone = formData.get('phone');
		const mobile = formData.get('mobile');
		const paymentMethod = formData.get('paymentMethod');
		const status = formData.get('status');
		const statusPayment = formData.get('statusPayment');
		const promoterId = formData.get('promoterId') as string | null;
		const cart = formData.get('cart') as string;
		const cartItem = cart ? JSON.parse(String(cart)) : null;
		const type = formData.get('type') as string;

		const filterOrderId = formData.get('filterOrderId') as string;
		const filterUserId = formData.get('filterUserId') as string;
		const filterSurname = formData.get('filterSurname') as string;
		const filterEmail = formData.get('filterEmail') as string;
		const filterPaymentMethod = formData.get('filterPaymentMethod') as string;
		const filterStatus = formData.get('filterStatus') as string;
		const filterStatusPayment = formData.get('filterStatusPayment') as string;
		const filterType = formData.get('filterType') as string;
		const filterCourseId = formData.get('filterCourseId') as string;

		const hasFilters = filterOrderId || filterUserId || filterSurname || filterEmail ||
			filterPaymentMethod || filterStatus || filterStatusPayment || filterType || filterCourseId;

		if (!orderId) {
			return fail(400, { action: 'modify', success: false, message: 'Dati mancanti' });
		}

		try {
			const resFetch = await fetch(`${BASE_URL}/api/mongo/find`, {
				method: 'POST',
				body: JSON.stringify({
					apiKey: APIKEY,
					schema: 'order',
					query: { orderId },
					projection: { _id: 0 },
					sort: { createdAt: -1 },
					limit: 1,
					skip: 0
				}),
				headers: {
					'Content-Type': 'application/json'
				}
			});

			if (!resFetch.ok) {
				const errorText = await resFetch.text();
				console.error('order find failed', resFetch.status, errorText);
				return fail(400, { action: 'modify', success: false, message: errorText });
			}

			const oldOrder = await resFetch.json();
			let oldStatusPayment = '';
			let orderCartItems = [];
			let stockAlreadyRestored = false;
			let membershipAlreadyApplied = false;
			let insuranceAlreadyApplied = false;
			// The cancel form only posts the orderId, so the enrolment side effects below have to
			// take the buyer's identity from the order itself.
			let orderEmail: string | null = null;
			let orderUserId: string | null = null;

			if (oldOrder.length > 0) {
				oldStatusPayment = oldOrder[0].payment.statusPayment;
				orderCartItems = oldOrder[0].cart;
				stockAlreadyRestored = oldOrder[0].stockRestored === true;
				membershipAlreadyApplied = oldOrder[0].membershipApplied === true;
				insuranceAlreadyApplied = oldOrder[0].insuranceApplied === true;
				orderEmail = oldOrder[0].invoicing?.email ?? oldOrder[0].shipping?.email ?? null;
				orderUserId = oldOrder[0].userId ?? null;
			}

			// Cancelling has to give the stock back. Stock is taken when the order is created —
			// straight away for bank transfer, when the payment lands for a card order — so the
			// return must happen whatever the payment status was. The old check required
			// `oldStatusPayment === 'pending'`, which meant cancelling a PAID order marked it
			// cancelled but never put the stock back, and the shop stayed short forever.
			// `stockRestored` keeps the return once-only, so cancelling twice cannot double it.
			if (statusPayment === 'canceled' && !stockAlreadyRestored) {
				const itemsToRestore = cartItem || orderCartItems;

				//const cartItems = orderData[0].cart;
				//const userEmail = orderData[0].invoicing?.email;
				//const userId = orderData[0].userId;

				if (itemsToRestore && itemsToRestore.length > 0) {
					const restoreEmail = (email as string) || orderEmail;
					const restoreUserId = (userId as string) || orderUserId;

					const restoreQty = itemsToRestore.map(async (item: any) => {
						const isEnrolment =
							item.type === 'course' || item.type === 'event' || item.type === 'membership';

						// Courses, events and memberships hold no stock. This used to `return` here,
						// which made every side effect below unreachable — cancelling a course left
						// the buyer enrolled and on the subscriber list.
						if (!isEnrolment) {
							const restoreQtyRes = await fetch(`${BASE_URL}/api/mongo/update`, {
								method: 'POST',
								body: JSON.stringify({
									apiKey: APIKEY,
									schema: 'product',
									query: { prodId: item.prodId },
									update: {
										$inc: {
											stockQty: item.orderQuantity || 1
										}
									},
									options: { upsert: false },
									multi: false
								}),
								headers: {
									'Content-Type': 'application/json'
								}
							});

							if (!restoreQtyRes.ok) {
								const errorData = await restoreQtyRes.json();
								console.error(`Failed to restore prodId ${item.prodId}:`, errorData);
								throw new Error(`Failed to restore stock for ${item.prodId}`);
							}
						}

						// Remove user from listSubscribers for courses, events, and memberships
						if (isEnrolment && restoreEmail) {
							const removeSubscriberRes = await fetch(`${BASE_URL}/api/mongo/update`, {
								method: 'POST',
								body: JSON.stringify({
									apiKey: APIKEY,
									schema: 'product',
									query: { prodId: item.prodId },
									update: {
										$pull: {
											listSubscribers: { email: restoreEmail }
										}
									},
									options: { upsert: false },
									multi: false
								}),
								headers: {
									'Content-Type': 'application/json'
								}
							});
							//console.log('removeSubscriberRes', removeSubscriberRes);

							if (!removeSubscriberRes.ok) {
								const errorData = await removeSubscriberRes.json();
								console.error(`Failed to remove subscriber from ${item.prodId}:`, errorData);
								throw new Error(`Failed to remove subscriber from ${item.prodId}`);
							}
						}

						// Remove course ID from user profile
						if (item.type === 'course' && restoreUserId) {
							const removeJoinedRes = await fetch(`${BASE_URL}/api/mongo/update`, {
								method: 'POST',
								body: JSON.stringify({
									apiKey: APIKEY,
									schema: 'user',  //product | order | user | layout | discount
									query: { userId: restoreUserId },
									update: {
										$pull: { courseJoined: item.prodId }
									},
									options: { upsert: false },
									multi: false
								}),
								headers: {
									'Content-Type': 'application/json'
								}
							});
							//console.log('removeJoinedRes', removeJoinedRes);

							if (!removeJoinedRes.ok) {
								const errorData = await removeJoinedRes.json();
								console.error(`Failed to remove courseJoined  from ${restoreUserId}:`, errorData);
								throw new Error(`Failed to remove courseJoined  from ${restoreUserId}`);
							}
						}
					});

					await Promise.all(restoreQty);
				}
			}

			const resUpdate = await fetch(`${BASE_URL}/api/mongo/update`, {
				method: 'POST',
				body: JSON.stringify({
					apiKey: APIKEY,
					schema: 'order',
					query: { orderId: orderId },
					update: {
						$set: {
							...(email && { 'shipping.email': email }),
							...(name && { 'shipping.name': name }),
							...(surname && { 'shipping.surname': surname }),
							...(city && { 'shipping.city': city }),
							...(address && { 'shipping.address': address }),
							...(postalCode && { 'shipping.postalCode': postalCode }),
							...(county && { 'shipping.county': county }),
							...(country && { 'shipping.country': country }),
							...(phone && { 'shipping.phone': phone }),
							...(mobile && { 'shipping.mobile': mobile }),
							...(status && { status }),
							...(promoterId && { promoterId: promoterId.trim() }),
							...(paymentMethod && { 'payment.method': paymentMethod }),
							...(statusPayment && { 'payment.statusPayment': statusPayment }),
							// remember that this order already had its stock returned
							...(statusPayment === 'canceled' && { stockRestored: true }),
						}
					},
					options: { upsert: false },
					multi: false
				}),
				headers: {
					'Content-Type': 'application/json'
				}
			});

			if (!resUpdate.ok) {
				const errorText = await resUpdate.text();
				console.error('order update failed', resUpdate.status, errorText);
				return fail(400, { action: 'modify', success: false, message: errorText });
			}
			const result = await resUpdate.json();

			// The INSURANCE year keeps the write-then-mark order (markApplied below): a user
			// update failure leaves the order unmarked so the confirmation can be retried, and
			// a marker failure must not fail the request — the user side effect already
			// happened — so it is logged instead of returned.
			// Claim a side effect atomically BEFORE writing it. Two confirmations of the same
			// bank transfer — two admins, or a double submit — both pass the
			// `oldStatusPayment === 'pending'` check read above; only one may add the year.
			const claimApplied = async (field: 'membershipApplied' | 'insuranceApplied') => {
				const claimRes = await fetch(`${BASE_URL}/api/mongo/update`, {
					method: 'POST',
					body: JSON.stringify({
						apiKey: APIKEY,
						schema: 'order',
						query: { orderId, [field]: { $ne: true } },
						update: { $set: { [field]: true } },
						options: { upsert: false },
						multi: false
					}),
					headers: {
						'Content-Type': 'application/json'
					}
				});
				// 400 = nothing matched: another confirmation already claimed this order
				if (claimRes.status === 400) return false;
				if (!claimRes.ok) {
					const errorText = await claimRes.text();
					throw new Error(`order ${field} claim failed (${claimRes.status}): ${errorText}`);
				}
				return true;
			};

			// Release the claim when the user write failed, so the confirmation can be retried
			// instead of leaving the order marked with no year on the account.
			const releaseApplied = async (field: 'membershipApplied' | 'insuranceApplied') => {
				const releaseRes = await fetch(`${BASE_URL}/api/mongo/update`, {
					method: 'POST',
					body: JSON.stringify({
						apiKey: APIKEY,
						schema: 'order',
						query: { orderId },
						update: { $set: { [field]: false } },
						options: { upsert: false },
						multi: false
					}),
					headers: {
						'Content-Type': 'application/json'
					}
				});
				if (!releaseRes.ok) {
					console.error(`order ${field} release failed`, releaseRes.status, await releaseRes.text());
				}
			};

			const markApplied = async (field: 'membershipApplied' | 'insuranceApplied') => {
				const markerRes = await fetch(`${BASE_URL}/api/mongo/update`, {
					method: 'POST',
					body: JSON.stringify({
						apiKey: APIKEY,
						schema: 'order',
						query: { orderId },
						update: { $set: { [field]: true } },
						options: { upsert: false },
						multi: false
					}),
					headers: {
						'Content-Type': 'application/json'
					}
				});
				if (!markerRes.ok) {
					const errorText = await markerRes.text();
					console.error(`order ${field} marker failed`, markerRes.status, errorText);
				}
			};

			if (statusPayment === 'done' && oldStatusPayment === 'pending' && promoterId && type === 'course') {
				const courseItem = (cartItem || orderCartItems).find((item: any) => item.type === 'course');
				if (courseItem) {
					const id = courseItem.layoutId;
					let points = 0;
					let pointsBase = 0;
					let pointsAvanzato = 0;
					if (id === 'XW7LYV2LG2BU') points = 10; // base
					if (id === '794792843') points = 40; // avanzato
					if (id === 'riflessologo') { // riflessologo
						pointsBase = 50;
						pointsAvanzato = 100;
					}

					const userPointsFetch = await fetch(`${BASE_URL}/api/mongo/update`, {
						method: 'POST',
						body: JSON.stringify({
							apiKey: APIKEY,
							schema: 'user',
							query: { email: promoterId },
							update: {
								$inc: {
									pointsBalance: points
								},
								$push: {
									pointsHistory: {
										points: points,
										note: `Commissione ${courseItem.layoutView.title} - Ordine ${orderId}`,
										date: new Date()
									}
								}
							},
							options: { upsert: false },
							multi: false
						}),
						headers: {
							'Content-Type': 'application/json'
						}
					});

					if (!userPointsFetch.ok) {
						return fail(400, {
							action: 'modify',
							success: false,
							message: `userPointsFetch: ${await userPointsFetch.text()}`
						});
					}
				}
			}

			if (statusPayment === 'done' && oldStatusPayment === 'pending' && promoterId && type === 'insurance') {
				const itemsToCheck = cartItem || orderCartItems;
				const arrayItem = itemsToCheck.find((item: any) => item.type === 'insurance');
				let points = 0;
				if (arrayItem && itemsToCheck.length === 2) {
					points = 25
				}
				if (points === 0) {
					console.log('no points');
				} else {

					const userPointsFetch = await fetch(`${BASE_URL}/api/mongo/update`, {
						method: 'POST',
						body: JSON.stringify({
							apiKey: APIKEY,
							schema: 'user',
							query: { email: promoterId },
							update: {
								$inc: {
									pointsBalance: points
								},
								$push: {
									pointsHistory: {
										points: points,
										note: `Commissione tessera + assicurazione - Ordine ${orderId}`,
										date: new Date()
									}
								}
							},
							options: { upsert: false },
							multi: false
						}),
						headers: {
							'Content-Type': 'application/json'
						}
					});

					if (!userPointsFetch.ok) {
						return fail(400, {
							action: 'modify',
							success: false,
							message: `userPointsFetch: ${await userPointsFetch.text()}`
						});
					}
				}
			}

			// Il piano "Socio praticante" (225 €) include la quota associativa: un ordine assicurativo
			// con una voce membership nel carrello deve rinnovare la tessera alla conferma del bonifico,
			// come fa il ramo carta (membership-insurance). Anche i corsi con tessera inclusa
			// passano di qui: courseHandler li salta finché il bonifico è pending.
			const insuranceIncludesMembership =
				type === 'insurance' &&
				(orderCartItems ?? []).some((item: any) => item?.type === 'membership');

			// Un corso con la tessera nel carrello: il bonifico la rinnova QUI alla conferma, ma
			// solo per gli ordini nuovi (membershipDeferred). Quelli creati prima della correzione
			// hanno già ricevuto l'anno da courseHandler: sommare anche qui lo raddoppierebbe.
			const courseIncludesMembership =
				type === 'course' &&
				oldOrder[0]?.membershipDeferred === true &&
				(orderCartItems ?? []).some((item: any) => item?.type === 'membership');

			if (statusPayment === 'done' && oldStatusPayment === 'pending' && !membershipAlreadyApplied && (courseIncludesMembership || type === 'membership' || insuranceIncludesMembership)) {
				const targetUserId = (userId as string) || orderUserId;

				// A vitalizio paid by bank transfer is granted HERE, when the money is confirmed.
				// The offline checkout creates the account with membershipStatus false and never sets
				// the level, so without this the buyer ends up "active" with no level and no expiry.
				// The pre-refactor code granted it at order creation, i.e. before the transfer arrived.
				const isVitalizio = (orderCartItems ?? []).some(
					(item: any) =>
						item?.type === 'membership' &&
						String(item?.title ?? '').toLowerCase().includes('vitalizio')
				);

				if (targetUserId) {
					const resFetch = await fetch(`${BASE_URL}/api/mongo/find`, {
						method: 'POST',
						body: JSON.stringify({
							apiKey: APIKEY,
							schema: 'user',
							query: { userId: targetUserId },
							projection: { _id: 0, membership: 1 },
							sort: { createdAt: -1 },
							limit: 1,
							skip: 0
						}),
						headers: {
							'Content-Type': 'application/json'
						}
					});

					if (!resFetch.ok) {
						const errorText = await resFetch.text();
						console.error('user fetch failed', resFetch.status, errorText);
						return fail(400, { action: 'modify', success: false, message: errorText });
					}

					const user = await resFetch.json();
					//console.log('user', user);
					const currentMembership = user?.[0]?.membership ?? {};

					const membershipSet: Record<string, any> = {};

					if (currentMembership.membershipStatus !== true) {
						membershipSet['membership.membershipStatus'] = true;
					}

					if (isVitalizio) {
						membershipSet['membership.membershipLevel'] = 'Socio vitalizio';
						membershipSet['membership.membershipStatus'] = true;
						membershipSet['membership.membershipExpiry'] = new Date(Date.now() + 36500 * 24 * 60 * 60 * 1000);
					} else if (type === 'membership' || insuranceIncludesMembership || courseIncludesMembership) {
						// Rinnovo ANTICIPATO (tessera ancora valida) → un anno si somma alla scadenza
						// attuale. Rinnovo TARDIVO o prima tessera → 12 mesi dalla data di pagamento
						// confermato, che per il bonifico è questa conferma. Stessa regola di
						// membershipHandler (carta).
						// Per i corsi la sola data non basta: un ospite creato dall'ordine ha già la
						// scadenza di default a +1 anno, e sommarla darebbe due anni. Si somma solo a una
						// tessera davvero attiva (membershipStatus true); la prima tessera parte da adesso.
						const currentExpiry = currentMembership.membershipExpiry
							? new Date(currentMembership.membershipExpiry)
							: null;
						const stillActive =
							(type !== 'course' || currentMembership.membershipStatus === true) &&
							currentExpiry !== null &&
							Number.isFinite(currentExpiry.getTime()) &&
							currentExpiry.getTime() > Date.now();
						const newExpiry = stillActive ? currentExpiry! : new Date();
						newExpiry.setFullYear(newExpiry.getFullYear() + 1);

						membershipSet['membership.membershipLevel'] = 'Socio ordinario';
						membershipSet['membership.membershipStatus'] = true;
						membershipSet['membership.membershipExpiry'] = newExpiry;
					}

					if (Object.keys(membershipSet).length > 0 && (await claimApplied('membershipApplied'))) {
						const userUpdateFetch = await fetch(`${BASE_URL}/api/mongo/update`, {
							method: 'POST',
							body: JSON.stringify({
								apiKey: APIKEY,
								schema: 'user',
								query: { userId: targetUserId },
								update: {
									$set: membershipSet
								},
								options: { upsert: false },
								multi: false
							}),
							headers: {
								'Content-Type': 'application/json'
							}
						});

						if (!userUpdateFetch.ok) {
							const errorText = await userUpdateFetch.text();
							console.error('user update failed', userUpdateFetch.status, errorText);
							await releaseApplied('membershipApplied');
							return fail(400, { action: 'modify', success: false, message: errorText });
						}

						// the claim above already marked the order
					}
				}
			}

			// Rinnovo dell'assicurazione pagato con bonifico: alla conferma del pagamento la
			// copertura si somma alla scadenza attuale (o decorre da oggi se è già scaduta), come
			// fa insuranceHandler per la carta. Una prima adesione non ha `insuranceExpiry` e
			// resta in attesa del modulo firmato.
			if (statusPayment === 'done' && oldStatusPayment === 'pending' && !insuranceAlreadyApplied && type === 'insurance') {
				const targetUserId = (userId as string) || orderUserId;

				if (targetUserId) {
					const insuranceUserRes = await fetch(`${BASE_URL}/api/mongo/find`, {
						method: 'POST',
						body: JSON.stringify({
							apiKey: APIKEY,
							schema: 'user',
							query: { userId: targetUserId },
							projection: { _id: 0, insurance: 1 },
							sort: { createdAt: -1 },
							limit: 1,
							skip: 0
						}),
						headers: {
							'Content-Type': 'application/json'
						}
					});

					if (!insuranceUserRes.ok) {
						const errorText = await insuranceUserRes.text();
						console.error('insurance user fetch failed', insuranceUserRes.status, errorText);
						return fail(400, { action: 'modify', success: false, message: errorText });
					}

					const insuranceUser = await insuranceUserRes.json();
					const storedExpiry = insuranceUser?.[0]?.insurance?.insuranceExpiry
						? new Date(insuranceUser[0].insurance.insuranceExpiry)
						: null;

					if (storedExpiry && Number.isFinite(storedExpiry.getTime())) {
						const newExpiry = storedExpiry.getTime() > Date.now() ? storedExpiry : new Date();
						newExpiry.setFullYear(newExpiry.getFullYear() + 1);

						const insuranceUpdateRes = await fetch(`${BASE_URL}/api/mongo/update`, {
							method: 'POST',
							body: JSON.stringify({
								apiKey: APIKEY,
								schema: 'user',
								query: { userId: targetUserId },
								update: {
									$set: {
										'insurance.insuranceStatus': true,
										'insurance.insuranceExpiry': newExpiry
									}
								},
								options: { upsert: false },
								multi: false
							}),
							headers: {
								'Content-Type': 'application/json'
							}
						});

						if (!insuranceUpdateRes.ok) {
							const errorText = await insuranceUpdateRes.text();
							console.error('insurance user update failed', insuranceUpdateRes.status, errorText);
							return fail(400, { action: 'modify', success: false, message: errorText });
						}

						await markApplied('insuranceApplied');
					}
				}
			}

			// FUORI DA TUTTI GLI IF - Riapplica i filtri se presenti
			if (hasFilters) {
				const filteredRes = await fetch(`${BASE_URL}/api/mongo/find`, {
					method: 'POST',
					body: JSON.stringify({
						apiKey: APIKEY,
						schema: 'order',
						query: {
							...(filterOrderId && { orderId: filterOrderId }),
							...(filterUserId && { userId: filterUserId }),
							...(filterSurname && { 'shipping.surname': { $regex: `.*${filterSurname}.*`, $options: 'i' } }),
							...(filterEmail && { 'shipping.email': { $regex: `.*${filterEmail}.*`, $options: 'i' } }),
							...(filterPaymentMethod && { 'payment.method': filterPaymentMethod }),
							...(filterStatus && { status: filterStatus }),
							...(filterStatusPayment && { 'payment.statusPayment': filterStatusPayment }),
							...(filterType && { type: filterType }),
							...(filterCourseId && {
								'cart': {
									$elemMatch: {
										type: { $in: ['course', 'event'] },
										prodId: filterCourseId
									}
								}
							}),
						},
						projection: { _id: 0, password: 0 },
						sort: { orderDate: -1 }, // 1:Sort ascending | -1:Sort descending
						limit: 50,
						skip: 0
					}),
					headers: {
						'Content-Type': 'application/json'
					}
				});

				if (filteredRes.ok) {
					const payload = await filteredRes.json();
					return { action: 'modify', success: true, message: result.message, payload };
				}
			}

			return { action: 'modify', success: true, message: result.message };

		} catch (error) {
			console.error('Error order modify:', error);
			return { action: 'modify', success: false, message: 'Error order modify' };
		}
	},

	delete: async ({ request, fetch, locals }) => {
		if (locals.user?.level !== 'admin' && locals.user?.level !== 'superadmin') {
			return fail(403, { action: 'delete', success: false, message: 'Permessi insufficienti' });
		}
		const formData = await request.formData();
		const orderId = formData.get('orderId');

		try {
			// First, fetch the order to get the cart items and user email
			const orderFetch = await fetch(`${BASE_URL}/api/mongo/find`, {
				method: 'POST',
				body: JSON.stringify({
					apiKey: APIKEY,
					schema: 'order',
					query: { orderId: orderId },
					projection: { cart: 1, userId: 1, invoicing: 1, stockRestored: 1, _id: 0 },
					sort: {},
					limit: 1,
					skip: 0
				}),
				headers: {
					'Content-Type': 'application/json'
				}
			});

			if (!orderFetch.ok) {
				const errorText = await orderFetch.text();
				console.error('order fetch failed', orderFetch.status, errorText);
				return fail(400, { action: 'delete', success: false, message: errorText });
			}

			const orderData = await orderFetch.json();
			//console.log('orderData', orderData);

			if (!orderData || orderData.length === 0) {
				return fail(400, { action: 'delete', success: false, message: 'Ordine non trovato' });
			}

			const cartItems = orderData[0].cart;
			const userEmail = orderData[0].invoicing?.email;
			const userId = orderData[0].userId;
			// Cancelling an order already returned its stock, and the order can still be deleted
			// afterwards. Without this the same quantity is added back twice.
			const stockAlreadyRestored = orderData[0].stockRestored === true;
			//console.log(userEmail, userId);

			// Restore stock quantities and remove user from listSubscribers
			if (cartItems && cartItems.length > 0) {
				const restoreOperations = cartItems.map(async (item) => {
					// Restore stock for products
					if (!stockAlreadyRestored && item.type !== 'course' && item.type !== 'event' && item.type !== 'membership') {
						const restoreQtyRes = await fetch(`${BASE_URL}/api/mongo/update`, {
							method: 'POST',
							body: JSON.stringify({
								apiKey: APIKEY,
								schema: 'product',
								query: { prodId: item.prodId },
								update: {
									$inc: {
										stockQty: item.orderQuantity || 1
									}
								},
								options: { upsert: false },
								multi: false
							}),
							headers: {
								'Content-Type': 'application/json'
							}
						});

						if (!restoreQtyRes.ok) {
							const errorData = await restoreQtyRes.json();
							console.error(`Failed to restore prodId ${item.prodId}:`, errorData);
							throw new Error(`Failed to restore stock for ${item.prodId}`);
						}
					}

					// Remove user from listSubscribers for courses, events, and memberships
					if ((item.type === 'course' || item.type === 'event' || item.type === 'membership') && userEmail) {
						const resFetch = fetch(`${BASE_URL}/api/mongo/find`, {
							method: 'POST',
							body: JSON.stringify({
								apiKey: APIKEY,
								schema: 'product', //product | order | user | layout | discount
								query: { prodId: item.prodId, type: item.type },
								projection: { _id: 0, password: 0 }, // 0: exclude | 1: include
								sort: { createdAt: -1 }, // 1:Sort ascending | -1:Sort descending
								limit: 1,
								skip: 0
							}),
							headers: {
								'Content-Type': 'application/json'
							}
						});
						const res = await resFetch;
						if (!res.ok) {
							//return fail(400, { action: 'renew', success: false, message: `res: ${await res.text()}` });
							const errorText = await res.text();
							console.error(`Product find failed for ${item.prodId}:`, errorText);
							throw new Error(`Product find failed for ${item.prodId}: ${errorText}`);
						}
						const response = await res.json()
						//console.log('response', response);
						if (response.length > 0) {
							const removeSubscriberRes = await fetch(`${BASE_URL}/api/mongo/update`, {
								method: 'POST',
								body: JSON.stringify({
									apiKey: APIKEY,
									schema: 'product',
									query: { prodId: item.prodId },
									update: {
										$pull: {
											listSubscribers: { email: userEmail }
										}
									},
									options: { upsert: false },
									multi: false
								}),
								headers: {
									'Content-Type': 'application/json'
								}
							});
							// console.log('removeSubscriberRes', removeSubscriberRes);
							// const data = await removeSubscriberRes.json();
							// console.log('removeSubscriberRes.json()', data);

							if (!removeSubscriberRes.ok) {
								const errorData = await removeSubscriberRes.json();
								console.error(`Failed to remove subscriber from ${item.prodId}:`, errorData);
								throw new Error(`Failed to remove subscriber from ${item.prodId}`);
							}
						}
					}

					// Remove course ID from user profile
					if (item.type === 'course' && userId) {
						const removeJoinedRes = await fetch(`${BASE_URL}/api/mongo/update`, {
							method: 'POST',
							body: JSON.stringify({
								apiKey: APIKEY,
								schema: 'user',  //product | order | user | layout | discount
								query: { userId },
								update: {
									$pull: { courseJoined: item.prodId }
								},
								options: { upsert: false },
								multi: false
							}),
							headers: {
								'Content-Type': 'application/json'
							}
						});
						//console.log('removeJoinedRes', removeJoinedRes);

						if (!removeJoinedRes.ok) {
							const errorData = await removeJoinedRes.json();
							console.error(`Failed to remove courseJoined  from ${userId}:`, errorData);
							throw new Error(`Failed to remove courseJoined  from ${userId}`);
						}
					}
				});

				await Promise.all(restoreOperations);
			}

			// Now delete the order
			const resFetch = await fetch(`${BASE_URL}/api/mongo/remove`, {
				method: 'POST',
				body: JSON.stringify({
					apiKey: APIKEY,
					schema: 'order',
					query: { orderId: orderId },
					multi: false,
				}),
				headers: {
					'Content-Type': 'application/json'
				}
			});

			if (!resFetch.ok) {
				const errorText = await resFetch.text();
				console.error('order delete failed', resFetch.status, errorText);
				return fail(400, { action: 'delete', success: false, message: errorText });
			}

			const result = await resFetch.json();

			return { action: 'delete', success: true, message: result.message };

		} catch (error) {
			console.error('Error order delete:', error);
			return fail(400, { action: 'delete', success: false, message: 'Error order delete' });
		}
	},

	filter: async ({ request, fetch, locals }) => {
		if (locals.user?.level !== 'admin' && locals.user?.level !== 'superadmin') {
			return fail(403, { action: 'filter', success: false, message: 'Permessi insufficienti' });
		}
		const formData = await request.formData();
		const orderId = formData.get('orderId');
		const userId = formData.get('userId');
		const name = formData.get('name');
		const surname = formData.get('surname');
		const email = formData.get('email');
		const paymentMethod = formData.get('paymentMethod');
		const status = formData.get('status');
		const statusPayment = formData.get('statusPayment');
		const type = formData.get('type');
		const courseId = formData.get('courseId');

		if (!orderId && !userId && !name && !surname && !email && !paymentMethod && !status && !statusPayment && !type && !courseId) {
			return fail(400, { action: 'filter', success: false, message: 'Dati mancanti' });
		}

		const resFetch = fetch(`${BASE_URL}/api/mongo/find`, {
			method: 'POST',
			body: JSON.stringify({
				apiKey: APIKEY,
				schema: 'order', //product | order | user | layout | discount
				query: {
					...(orderId && { orderId }),
					...(userId && { userId }),
					...(name && { 'shipping.name': { $regex: `.*${name}.*`, $options: 'i' } }),
					...(surname && { 'shipping.surname': { $regex: `.*${surname}.*`, $options: 'i' } }),
					...(email && { 'shipping.email': { $regex: `.*${email}.*`, $options: 'i' } }),
					...(paymentMethod && { 'payment.method': paymentMethod }),
					...(status && { status }),
					...(statusPayment && { 'payment.statusPayment': statusPayment }),
					...(type && { 'type': type }),
					...(courseId && {
						'cart': {
							$elemMatch: {
								type: { $in: ['course', 'event'] },
							prodId: courseId
						}
					}
				}),
			},
			projection: { _id: 0, password: 0 },
			sort: { orderDate: -1 }, // 1:Sort ascending | -1:Sort descending
				limit: 50,
				skip: 0
			}),
			headers: {
				'Content-Type': 'application/json'
			}
		});

		try {
			const res = await resFetch;

			if (!res.ok) {
				const errorText = await res.text();
				console.error('order filter failed', res.status, errorText);
				return fail(400, { action: 'filter', success: false, message: errorText });
			}
			const payload = await res.json();

			return { action: 'filter', success: true, message: 'Filtro attivato', payload };

		} catch (error) {
			console.error('Error filter:', error);
			return { action: 'filter', success: false, message: 'Error order filter' };
		}
	},

	changePage: async ({ request, fetch, locals }) => {
		if (locals.user?.level !== 'admin' && locals.user?.level !== 'superadmin') {
			return fail(403, { action: 'changePage', success: false, message: 'Permessi insufficienti' });
		}
		const formData = await request.formData();
		const navigation = formData.get('navigation');
		const itemsPerPage = Number(formData.get('itemsPerPage'));
		let currentPage = Number(formData.get('currentPage'));

		const orderId = formData.get('orderId');
		const userId = formData.get('userId');
		const surname = formData.get('surname');
		const email = formData.get('email');
		const paymentMethod = formData.get('paymentMethod');
		const status = formData.get('status');
		const statusPayment = formData.get('statusPayment');
		const type = formData.get('type');
		const courseId = formData.get('courseId');

		if (navigation === 'prev') {
			currentPage = Math.max(1, currentPage - 1);
		} else if (navigation === 'next') {
			currentPage += 1;
		} else if (navigation === 'reset') {
			currentPage = 1;
		}

		const skipItems = (currentPage - 1) * itemsPerPage;

		try {
			const res = await fetch(`${BASE_URL}/api/mongo/find`, {
				method: 'POST',
				body: JSON.stringify({
					apiKey: APIKEY,
					schema: 'order',
					query: {
						// Applica tutti i filtri se presenti
						...(orderId && { orderId }),
						...(userId && { userId }),
						...(surname && { 'shipping.surname': { $regex: `.*${surname}.*`, $options: 'i' } }),
						...(email && { 'shipping.email': { $regex: `.*${email}.*`, $options: 'i' } }),
						...(paymentMethod && { 'payment.method': paymentMethod }),
						...(status && { status }),
						...(statusPayment && { 'payment.statusPayment': statusPayment }),
						...(type && { 'type': type }),
						...(courseId && {
							'cart': {
								$elemMatch: {
									type: { $in: ['course', 'event'] },
									prodId: courseId
								}
							}
						}),
					},
					projection: { _id: 0, password: 0 },
					sort: { orderDate: -1 },
					limit: itemsPerPage,
					skip: skipItems
				}),
				headers: {
					'Content-Type': 'application/json'
				}
			});

			if (!res.ok) {
				const errorText = await res.text();
				console.error('order changePage failed', res.status, errorText);
				return fail(400, {
					action: 'changePage',
					success: false,
					message: `changePage Error: ${errorText}`
				});
			}

			const result = await res.json();

			return {
				action: 'changePage',
				success: true,
				message: 'Pagina caricata',
				payload: { result, currentPage }
			};

		} catch (error) {
			console.error('Error changePage:', error);
			return fail(400, {
				action: 'changePage',
				success: false,
				message: 'Error changePage'
			});
		}
	},

	downloadCsv: async ({ request, fetch, locals }) => {
		if (locals.user?.level !== 'admin' && locals.user?.level !== 'superadmin') {
			return fail(403, { action: 'downloadCsv', success: false, message: 'Permessi insufficienti' });
		}
		try {
			const resFetch = await fetch(`${BASE_URL}/api/mongo/find`, {
				method: 'POST',
				body: JSON.stringify({
					apiKey: APIKEY,
					schema: 'order', //product | order | user | layout | discount
					query: {},
					projection: { _id: 0 }, // 0: exclude | 1: include
					sort: { createdAt: -1 }, // 1:Sort ascending | -1:Sort descending
					limit: 10000,
					skip: 0
				}),
				headers: {
					'Content-Type': 'application/json'
				}
			});
			if (!resFetch.ok) {
				const errorText = await resFetch.text();
				console.error('downloadCsv fetch failed', resFetch.status, errorText);
				return fail(400, { action: 'downloadCsv', success: false, message: `resFetch: ${await resFetch.text()}` });
			}
			const content = await resFetch.json();
			//console.log('content', content.length);

			return { action: 'downloadCsv', success: true, message: 'Download report', payload: content };

		} catch (error) {
			console.error('Errore durante la generazione e il download del CSV:', error);
			return fail(500, { action: 'downloadCsv', success: false, message: 'Si è verificato un errore durante la generazione del report.' });
		}
	},
} satisfies Actions;
