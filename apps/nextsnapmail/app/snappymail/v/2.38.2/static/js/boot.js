(doc => {

const
	qUri = path => doc.location.pathname.replace(/\/+$/,'') + '/?/' + path,
	eId = id => doc.getElementById('rl-'+id),
	admin = '1' == eId('app').dataset.admin,
	accountContext = () => {
		const value = new URLSearchParams(doc.location.search).get('account') || '';
		return !admin && /^[a-f0-9]{40}$/i.test(value) ? value.toLowerCase() : (admin ? '0' : 'main');
	},
	mimeJSON = 'application/json',

	toggle = div => {
		eId('loading').hidden = true;
		div.hidden = false;
	},
	showError = msg => {
		let div = eId('loading-error');
		div.append(msg);
		toggle(div);
	},

	loadScript = (src, ordered) => src ? new Promise((resolve, reject) => {
			const script = doc.createElement('script');
			script.onload = () => resolve();
			script.onerror = () => reject('Failed loading ' + src);
			// Ordered scripts download in parallel and still run in document order
			script.async = true !== ordered;
			script.src = src;
			doc.head.append(script);
		}) : Promise.reject('src is empty'),

	// The embedded page carries AppData, so opening mail needs no request for it
	page = (() => {
		try {
			return JSON.parse(eId('startup-data').textContent) || {};
		} catch (e) {
			return {};
		}
	})();

try {
	let nsmctoken = doc.cookie.match(/(^|;) ?nsmctoken=([^;]+)/);
	nsmctoken = nsmctoken ? nsmctoken[2] : localStorage.getItem('nsmctoken');
	if (!nsmctoken) {
		let data = new Uint8Array(16);
		crypto.getRandomValues(data);
		nsmctoken = encodeURIComponent(btoa(String.fromCharCode(...data)));
	}
	localStorage.setItem('nsmctoken', nsmctoken);
	doc.cookie = 'nsmctoken='+nsmctoken+";path=/;samesite=strict";
} catch (e) {
	console.error(e);
}

let RL_APP_DATA = {};

window.rl = {
	adminArea: () => admin,

	settings: {
		get: name => RL_APP_DATA[name],
		set: (name, value) => RL_APP_DATA[name] = value,
		app: name => RL_APP_DATA.System[name]
	},

	setTitle: title =>
		doc.title = (title || '') + (RL_APP_DATA.title ? (title ? ' - ' : '') + RL_APP_DATA.title : ''),

	setData: appData => {
		RL_APP_DATA = appData;
		rl.app.refresh();
	},

	loadScript: loadScript,

	fetch: (resource, init, postData) => {
		init = Object.assign({
			mode: 'same-origin',
			cache: 'no-cache',
			redirect: 'error',
			referrerPolicy: 'no-referrer',
			credentials: 'same-origin',
			headers: {}
		}, init);
		let asJSON = 1,
			XToken = (RL_APP_DATA.System || {}).token,
			object = {};
		if (postData) {
			init.method = 'POST';
			if (postData instanceof FormData) {
				postData.forEach((value, key) => {
					if (value instanceof File) {
						asJSON = 0;
					} else if (!Reflect.has(object, key)) {
						object[key] = value;
					} else {
						Array.isArray(object[key]) || (object[key] = [object[key]]);
						object[key].push(value);
					}
				});
				if (asJSON) {
					postData = object;
//					postData.XToken = XToken;
				} else {
					XToken && postData.set('XToken', XToken);
				}
			}
			if (asJSON) {
				init.headers['Content-Type'] = mimeJSON;
				postData = JSON.stringify(postData);
			}
			init.body = postData;
		}
		XToken && (init.headers['X-SM-Token'] = XToken);
//		init.headers = new Headers(init.headers);
		return fetch(resource, init);
	},

	fetchJSON: (resource, init, postData) => {
		init = Object.assign({ headers: {} }, init);
		init.headers.Accept = mimeJSON;
		return rl.fetch(resource, init, postData).then(response => {
			if (response.ok) {
				const ct = response.headers.get('Content-Type');
				if (!ct.startsWith(mimeJSON)) {
					return Promise.reject(new Error(`Invalid Content-Type '${ct}' for url '${resource}'`));
				}
				/* TODO: use this for non-developers?
				response.clone()
				let data = response.text();
				try {
					return JSON.parse(data);
				} catch (e) {
					console.error(e);
//					console.log(data);
					return Promise.reject(Notifications.JsonParse);
					return {
						Result: false,
						code: 952, // Notifications.JsonParse
						message: e.message,
						messageAdditional: data
					}
				}
				*/
				return response.json();
			}
			return Promise.reject(new Error('Network response error: ' + response.status));
		});
	}
};

/**
 * Fast startup.
 *
 * The plan (localStorage) lists the read requests that opening a folder needed
 * last time. Boot sends it while the application scripts are still loading.
 * Snapshots (IndexedDB) hold the last responses, encrypted with a key that only
 * the authenticated page delivers. The application takes a snapshot for its
 * first paint and corrects it with the network answer.
 */
rl.startup = (() => {
	const account = page.appData?.Auth && page.appData.accountHash,
		enabled = !!(!admin && account && page.cacheKey && window.indexedDB && window.crypto?.subtle);
	if (!enabled) {
		const nothing = () => {};
		return { accounts: page.accounts, send: nothing, take: nothing, expect: nothing, remember: nothing, store: nothing, clear: nothing };
	}

	const
		DB_NAME = 'nextsnapmail-startup',
		STORE = 'snapshots',
		PLAN_KEY = DB_NAME + ':' + account,
		MAX_AGE = 7 * 86400000,
		MAX_ROUTES = 8,
		// An answer that nobody took by then is too old for a first paint
		EARLY_LIFETIME = 20000,
		// Responses are only reused by the code that wrote them
		version = [page.appData.System?.assetVersion, page.appData.PluginsLink].join('|'),
		bytes = value => Uint8Array.from(atob(value), char => char.charCodeAt(0)),
		idle = fn => window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 200),
		early = new Map(),
		actions = new Set(['Folders', 'MessageList']),
		planned = new Set(),

		// Every address of the Inbox opens the same first list
		routeOf = hash => {
			hash = hash.replace(/\/m\d+$/, '');
			return /^#?\/?(mailbox(\/INBOX)?\/?)?$/i.test(hash) ? '' : hash;
		},

		plans = (() => {
			try {
				const value = JSON.parse(localStorage.getItem(PLAN_KEY));
				return value?.version === version && value.routes || {};
			} catch (e) {
				return {};
			}
		})(),

		describe = (action, params, url) => {
			if (!actions.has(action)) {
				return;
			}
			if (!params && url) {
				// GET requests carry their parameters in the last path segment
				try {
					params = JSON.parse(new TextDecoder().decode(
						bytes(url.slice(url.lastIndexOf('/') + 1).replace(/-/g, '+').replace(/_/g, '/'))
					));
				} catch (e) {
					return;
				}
			}
			const values = Object.assign({}, params);
			// These only describe what the browser already knows
			delete values.Action;
			delete values.uidNext;
			delete values.hash;
			if ('MessageList' === action && (!values.folder || values.offset || values.search || +values.threadUid)) {
				return;
			}
			return {
				action: action,
				params: values,
				key: action + JSON.stringify(Object.keys(values).sort().map(name => [name, values[name]]))
			};
		},

		remember = (route, group, requests) => {
			requests.forEach(request => {
				actions.add(request.action);
				planned.add(request.key);
			});
			const previous = JSON.stringify(plans[route]?.[group]);
			if (previous !== JSON.stringify(requests)) {
				const plan = Object.assign({}, plans[route], { [group]: requests });
				delete plans[route];
				plans[route] = plan;
				Object.keys(plans).slice(0, -MAX_ROUTES).forEach(name => name && delete plans[name]);
				try {
					localStorage.setItem(PLAN_KEY, JSON.stringify({ version: version, routes: plans }));
				} catch (e) {
					// The plan is optional
				}
			}
		},

		cryptoKey = crypto.subtle.importKey('raw', bytes(page.cacheKey), 'AES-GCM', false, ['encrypt', 'decrypt']),
		database = new Promise((resolve, reject) => {
			const request = indexedDB.open(DB_NAME, 1);
			request.onupgradeneeded = () => request.result.createObjectStore(STORE);
			request.onsuccess = () => {
				const db = request.result;
				db.onversionchange = () => db.close();
				resolve(db);
			};
			request.onerror = request.onblocked = () => reject(request.error);
		}),
		run = (mode, fn) => database.then(db => new Promise((resolve, reject) => {
			const transaction = db.transaction(STORE, mode),
				request = fn(transaction.objectStore(STORE));
			transaction.oncomplete = () => resolve(request?.result);
			transaction.onerror = transaction.onabort = () => reject(transaction.error);
		})),
		seal = (key, iv) => ({ name: 'AES-GCM', iv: iv, additionalData: new TextEncoder().encode(version + key) }),

		read = key => Promise.all([cryptoKey, run('readonly', store => store.get(account + key))])
			.then(([secret, entry]) => entry && entry.version === version && Date.now() - entry.time < MAX_AGE
				? crypto.subtle.decrypt(seal(key, entry.iv), secret, entry.data)
					.then(data => JSON.parse(new TextDecoder().decode(data)))
				: null)
			.catch(() => null),
		write = (key, text) => {
			const iv = crypto.getRandomValues(new Uint8Array(12));
			return cryptoKey
				.then(secret => crypto.subtle.encrypt(seal(key, iv), secret, new TextEncoder().encode(text)))
				.then(data => run('readwrite', store =>
					store.put({ version: version, time: Date.now(), iv: iv, data: data }, account + key)))
				.catch(() => 0);
		},
		prune = () => run('readwrite', store => {
			store.openCursor().onsuccess = event => {
				const cursor = event.target.result;
				if (cursor) {
					(cursor.value.version === version && Date.now() - cursor.value.time < MAX_AGE) || cursor.delete();
					cursor.continue();
				}
			};
		}).catch(() => 0),

		post = (action, params) => rl.fetchJSON(
			qUri(`Json/&q[]=/${account}/`), {}, Object.assign({}, params, { Action: action })
		),
		usable = data => data?.Result ? data : Promise.reject(new Error('startup')),
		offer = (request, fresh) => {
			fresh = fresh.then(usable);
			fresh.catch(() => 0);
			early.set(request.key, { fresh: fresh, cached: read(request.key) });
		};

	Object.values(plans).forEach(plan => Object.values(plan).forEach(requests => requests.forEach(request => {
		actions.add(request.action);
		planned.add(request.key);
	})));

	return {
		/** Accounts and identities, delivered with the page */
		accounts: page.accounts,

		/**
		 * Send what this address needed last time.
		 * Returns a promise that tells whether that visit can be shown, if there was one.
		 */
		send: () => {
			const plan = plans[routeOf(doc.location.hash)] || {},
				list = plan.list || [];
			if (list.length) {
				// One PHP process and one IMAP login for the folders and their list
				const batch = post('Batch', {
					Requests: list.map(request => Object.assign({}, request.params, { Action: request.action }))
				});
				list.forEach((request, index) => offer(request, batch.then(data => data?.Result?.[index])));
			}
			Object.keys(plan).forEach(group => 'list' === group
				|| plan[group].forEach(request => offer(request, post(request.action, request.params))));
			setTimeout(() => early.clear(), EARLY_LIFETIME);
			setTimeout(() => idle(prune), 10000);
			return early.size
				? Promise.all([...early.values()].map(entry => entry.cached)).then(list => list.some(data => data))
				: undefined;
		},

		/** Use an early answer once */
		take: (action, params, url) => {
			const request = early.size && describe(action, params, url),
				entry = request && early.get(request.key);
			entry && early.delete(request.key);
			return entry || undefined;
		},

		/** Learn the folder list and first message page of the current address */
		expect: (action, params, url) => {
			const request = 'MessageList' === action && describe(action, params, url);
			if (request) {
				remember(
					'INBOX' === request.params.folder.toUpperCase() ? '' : routeOf(doc.location.hash),
					'list', [describe('Folders', {}), request]
				);
			}
		},

		/** Let a plugin declare the read requests of its own Inbox view */
		remember: (group, requests) => {
			requests.forEach(request => actions.add(request.action));
			remember('', group, requests.map(request => describe(request.action, request.params)));
		},

		/** Keep the last answer of a planned request */
		store: (action, params, url, data) => {
			const request = data?.Result && describe(action, params, url);
			if (request && planned.has(request.key)) {
				// Serialize now: consumers may reorder this very object
				const text = JSON.stringify(data);
				idle(() => write(request.key, text));
			}
		},

		clear: () => {
			early.clear();
			// Linked accounts leave with the main one
			Object.keys(localStorage).forEach(name =>
				name.startsWith(DB_NAME + ':') && localStorage.removeItem(name));
			return run('readwrite', store => store.clear()).catch(() => 0);
		}
	};
})();

// Resolves when the theme applies, so the application never paints without it
const loadTheme = () => new Promise(resolve => {
	const style = doc.getElementById('app-theme-style'),
		href = style?.dataset.href;
	if (!href) {
		return resolve();
	}
	const link = doc.createElement('link');
	link.id = 'app-theme-link';
	link.rel = 'stylesheet';
	link.onload = () => resolve();
	link.onerror = () => {
		// The application then requests the theme itself
		link.remove();
		delete style.dataset.name;
		resolve();
	};
	link.href = href;
	style.before(link);
});

/**
 * The deferred scripts of Nextcloud start when the parser ends, and then no frame is
 * painted for several hundred milliseconds. Small uncached scripts keep the parser
 * waiting, one round trip at a time, until the snapshots are on the screen.
 */
const holdParser = (snapshots, nonce) => {
	const end = performance.now() + 600,
		src = page.appData.StaticLibsJs.replace(/(min\/)?libs(\.min)?\.js.*$/, 'hold.js?'),
		wait = () => doc.write(`<script nonce="${nonce}" src="${src}${performance.now()}"></` + 'script>');
	let painted = false;
	snapshots.then(some => some
		// The application renders them in this same task: the next frame shows them
		? setTimeout(() => requestAnimationFrame(() => {
			const frame = new MessageChannel();
			frame.port1.onmessage = () => painted = true;
			frame.port2.postMessage(0);
		}))
		: painted = true
	);
	// Called by hold.js
	rl.hold = () => painted || performance.now() > end ? delete rl.hold : wait();
	wait();
};

/**
 * The page of a logged-in user contains the theme and the scripts as elements that
 * block the parser. They run before the deferred scripts of Nextcloud, which would
 * otherwise keep the browser busy first. The page calls rl.open() after the last one.
 */
const startPage = () => {
	const nonce = doc.currentScript?.nonce;
	let failed = '', snapshots;
	RL_APP_DATA = page.appData;
	doc.addEventListener('error', event => {
		const element = event.target;
		if ('app-theme-link' === element.id) {
			// The application then requests the theme itself
			element.remove();
			delete doc.getElementById('app-theme-style').dataset.name;
		} else if (element.dataset?.rlStartup) {
			failed = failed || element.src;
		}
	}, true);
	rl.open = () => {
		if (failed || !rl.app) {
			showError('Failed loading ' + (failed || 'the application'));
		} else {
			rl.app.bootstart();
			snapshots && 'visible' === doc.visibilityState && holdParser(snapshots, nonce);
		}
	};
	snapshots = rl.startup.send();
};

const start = appData => {
	RL_APP_DATA = appData;
	const assetVersion = encodeURIComponent(appData.System.assetVersion || appData.System.version),
		url = appData.StaticLibsJs + (appData.StaticLibsJs.includes('?') ? '&' : '?') + 'v=' + assetVersion,
		cb = () => rl.app.bootstart();
	Promise.all([
		loadScript(url, true),
		loadScript(url.replace('/libs.', `/${admin?'admin':'app'}.`), true),
		appData.PluginsLink && loadScript(qUri(appData.PluginsLink), true),
		loadTheme()
	])
	.then(() => rl.app
		? cb()
		: doc.addEventListener('readystatechange', () => 'complete' == doc.readyState && cb())
	)
	.catch(e => {
		showError(e);
		throw e;
	});
};

if (!navigator.cookieEnabled) {
	toggle(eId('NoCookie'));
} else if (![].flat) {
	toggle(eId('BadBrowser'));
} else {
	page.appData
		? startPage()
		: rl.fetchJSON(qUri(`${admin ? 'Admin' : ''}AppData/${accountContext()}/${Math.random().toString().slice(2)}/`))
			.then(start)
			.catch(e => showError(e));
}

})(document);
