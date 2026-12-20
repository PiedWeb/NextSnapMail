/* Account-safe mailbox operations. Immediate reversible feedback, confirmed success, no blind retries. */
(() => {
    'use strict';
    const api = window.PiedWebUx = window.PiedWebUx || {};
    const t = (fr,en) => (document.documentElement.lang || 'fr').startsWith('fr') ? fr : en;
    const active = () => document.documentElement.classList.contains('pw-theme');
    const account = () => String(window.rl?.settings?.get?.('accountHash') || '');
    const request = params => new Promise((resolve,reject) => {
        if (!window.rl?.pluginRemoteRequest) return reject(new Error('mail'));
        rl.pluginRemoteRequest((code,data) => {
            const result = data?.Result;
            code || !result || result.error ? reject(new Error(result?.error || 'mail')) : resolve(result);
        }, 'PiedWebFeed', params, 120000);
    });
    const reason = error => ({
        changed:t('Le dossier a changé. Actualisez avant de refaire la sélection.','The folder changed. Refresh before selecting again.'),
        expired:t('La sélection a expiré. Sélectionnez de nouveau les messages.','The selection expired. Select the messages again.'),
        capability:t('Ce serveur ne permet pas ce déplacement réversible. Aucune suppression définitive ne sera tentée.','This server does not support this reversible move. Permanent deletion will not be attempted.'),
        missing:t('Certains messages ne sont plus à cet emplacement. Actualisez la liste.','Some messages are no longer here. Refresh the list.'),
        uncertain:t('Résultat non confirmé. Actualisez et vérifiez avant de recommencer.','Unconfirmed result. Refresh and check before trying again.'),
        sender:t('Le service de rappel est indisponible.','The reminder service is unavailable.'),
        scope:t('La portée de la sélection a changé. Sélectionnez à nouveau.','The selection scope changed. Select again.'),
        trash:t('Vérifiez le dossier Corbeille dans Paramètres → Dossiers → Dossiers systèmes.',
            'Check the Trash folder in Settings → Folders → System folders.'),
        busy:t('Une opération est déjà en cours. Patientez avant de recommencer.','An operation is already running. Wait before trying again.')
    })[error?.message] || t('Opération interrompue. Vérifiez la liste avant de recommencer.','Operation interrupted. Check the list before trying again.');
    const mobileList = matchMedia('(max-width:799px), (pointer:coarse)');
    const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)');
    const stagedRows = new WeakMap();
    const stageRows = rows => {
        const focus = document.activeElement, staged = [...new Set(rows)].filter(row => row instanceof Element
            && row.isConnected && !stagedRows.has(row)).map(row => {
                const entry = {row, ariaHidden:row.getAttribute('aria-hidden'), inert:row.inert, committed:false};
                stagedRows.set(row,entry);
                return entry;
            });
        const keepSpace = mobileList.matches;
        const animate = keepSpace && staged.length === 1;
        staged.forEach(({row}) => {
            row.classList.toggle('pw-row-waiting',keepSpace);
            row.classList.add('pw-row-pending'); row.setAttribute('aria-hidden','true');
            row.inert = true;
        });
        return {
            commit:async () => {
                await Promise.all(staged.map(async entry => {
                    const {row} = entry;
                    if (animate && row.isConnected && !reducedMotion.matches) {
                        const height = row.getBoundingClientRect().height;
                        if (height) {
                            const {paddingTop,paddingBottom} = getComputedStyle(row);
                            row.classList.add('pw-row-collapsing');
                            const animation = row.animate([
                                {height:`${height}px`,paddingTop,paddingBottom},
                                {height:'0px',paddingTop:'0px',paddingBottom:'0px'}
                            ],{duration:160,easing:'ease-out',fill:'forwards'});
                            await animation.finished.catch(() => {});
                            row.classList.remove('pw-row-waiting','pw-row-collapsing');
                            animation.cancel();
                        }
                    }
                    row.classList.remove('pw-row-waiting');
                    entry.committed = true;
                }));
            },
            rollback:() => {
                const changed = staged.filter(({row}) => clearStage(row));
                if (changed.some(({row}) => row.contains(focus)) && focus.isConnected
                    && document.activeElement === document.body) focus.focus({preventScroll:true});
            }
        };
    };
    const clearStage = (row, committedOnly = false) => {
        const entry = stagedRows.get(row);
        if (!entry || (committedOnly && !entry.committed)) return false;
        stagedRows.delete(row);
        row.classList.remove('pw-row-pending','pw-row-waiting');
        entry.ariaHidden == null ? row.removeAttribute('aria-hidden') : row.setAttribute('aria-hidden',entry.ariaHidden);
        row.inert = entry.inert;
        return true;
    };
    const nativeRows = (folder,ids) => {
        const wanted = new Set([...ids].map(Number));
        return [...document.querySelectorAll('#V-MailMessageList .messageListItem')].filter(row => {
            const message = window.ko?.dataFor?.(row);
            return message && String(message.folder) === String(folder) && wanted.has(Number(message.uid));
        });
    };
    let notice, label, undoButton, closeButton, undoTokens = [], timer, busy = false, running = false;
    const mountNotice = () => {
        if (notice?.isConnected) return;
        notice = document.createElement('aside'); notice.className = 'pw-mailbox-notice'; notice.hidden = true;
        label = document.createElement('span'); label.setAttribute('role','status'); label.setAttribute('aria-live','polite');
        undoButton = document.createElement('button'); undoButton.type = 'button'; undoButton.textContent = t('Annuler','Undo');
        closeButton = document.createElement('button'); closeButton.type = 'button'; closeButton.textContent = '×';
        closeButton.setAttribute('aria-label',t('Fermer la notification','Dismiss notification'));
        notice.append(label,undoButton,closeButton); (document.getElementById('rl-app') || document.body).append(notice);
        closeButton.addEventListener('click',() => { if (!busy) notice.hidden = true; });
        undoButton.addEventListener('click',async () => {
            if (busy || running || !undoTokens.length) return;
            busy = true; undoButton.disabled = closeButton.disabled = true; clearTimeout(timer);
            notice.dataset.state = 'busy'; notice.setAttribute('aria-busy','true');
            const tokens = undoTokens.splice(0); let restored = 0;
            try {
                for (const undoToken of tokens) {
                    let cursor = 0, result;
                    do {
                        label.textContent = t('Restauration…','Restoring…');
                        result = await request({operation:'undo',undoToken,cursor});
                        if (!Number.isSafeInteger(Number(result.cursor)) || Number(result.cursor) < cursor
                            || (!result.done && Number(result.cursor) <= cursor)) throw new Error('uncertain');
                        cursor = Number(result.cursor); if (result.failures?.length) throw new Error('uncertain');
                    } while (!result.done);
                    restored += cursor;
                }
                show(t(`${restored} message(s) restauré(s).`,`${restored} message(s) restored.`));
            } catch (error) { show(reason(error),[],true); }
            finally {
                busy = false; notice.removeAttribute('aria-busy');
                undoButton.disabled = closeButton.disabled = false; changed({undo:true});
            }
        });
    };
    const show = (text,tokens = [],failed = false) => {
        mountNotice(); clearTimeout(timer); undoTokens = tokens;
        label.textContent = text; notice.hidden = false; notice.dataset.state = failed ? 'error' : '';
        undoButton.hidden = !tokens.length;
        undoButton.disabled = busy || running;
        // Do not expire a focused Undo control while someone is deciding.
        timer = setTimeout(() => { if (!notice.contains(document.activeElement) && !busy) notice.hidden = true; },30000);
    };
    let refreshNativeList;
    const refreshNative = () => {
        if (refreshNativeList) refreshNativeList();
        else rl.app?.messageList?.reload?.(false,true);
    };
    const changed = detail => {
        refreshNative();
        dispatchEvent(new CustomEvent('pw-mailbox-changed',{detail}));
    };
    const prepare = params => request({operation:'prepare',...params});
    const run = async (snapshot,action,extra = {},progress,pending) => {
        if (busy || running) throw new Error('busy');
        running = true;
        let cursor = Number(snapshot.cursor || 0), result;
        const tokens = [];
        try {
            if (!Number.isSafeInteger(Number(snapshot.count)) || Number(snapshot.count) < 0) throw new Error('uncertain');
            if (!Number(snapshot.count)) {
                pending?.rollback();
                show(t('Aucun message à modifier.','No messages to update.'));
                return {cursor:0,count:0,done:true,failures:[]};
            }
            do {
                progress?.(cursor,Number(snapshot.count || 0));
                result = await request({operation:'action',token:snapshot.token,cursor,action,confirmed:'1',...extra});
                if (!Number.isSafeInteger(Number(result.cursor)) || Number(result.cursor) < cursor || Number(result.cursor) > Number(snapshot.count)
                    || (!result.done && Number(result.cursor) <= cursor)) throw new Error('uncertain');
                cursor = Number(result.cursor);
                // Failures recorded before mutation are certain. Process the
                // remaining groups; an undo snapshot is usable only at done.
                if (result.done && result.undoToken) tokens.push(result.undoToken);
            } while (!result.done);
            const failures = result.failures || [];
            const failed = failures.reduce((sum,failure) => sum + Math.max(0,Number(failure.count) || 0),0);
            const confirmed = Math.max(0,cursor-failed), partial = !!result.partial || failures.length > 0;
            let description;
            if (action === 'trash') {
                description = confirmed ? t(`${confirmed} message(s) mis à la corbeille.`,`${confirmed} message(s) moved to Trash.`)
                    : t('Aucun message mis à la corbeille.','No messages moved to Trash.');
            } else {
                description = confirmed ? t(`${confirmed} message(s) mis à jour.`,`${confirmed} message(s) updated.`)
                    : t('Aucun message mis à jour.','No messages updated.');
            }
            const details = [...new Set(failures.map(failure => reason({message:failure.error})))];
            if (partial && !details.length) details.push(t('Vérifiez les comptes concernés.','Check the affected accounts.'));
            if (confirmed && !partial) await pending?.commit();
            else pending?.rollback();
            show([description,...details].join(' '),tokens,partial);
            return {...result,confirmed,partial};
        } catch (error) { pending?.rollback(); show(reason(error),[],true); error.mailboxNotified = true; throw error; }
        finally { running = false; if (undoButton) undoButton.disabled = busy; changed(); }
    };
    const perform = async (params,action,extra = {},pending) => {
        if (busy || running) throw new Error('busy');
        const snapshot = await prepare(params);
        return run(snapshot,action,extra,undefined,pending);
    };
    const uids = message => [...new Set([Number(message.uid),...(typeof message.threads === 'function' ? message.threads() : message.threads || [])]
        .map(Number).filter(uid => Number.isSafeInteger(uid) && uid > 0))];
    const nativeValidity = () => {
        const value = window.rl?.app?.messageList?.uidValidity;
        return Number(typeof value === 'function' ? value() : value) || 0;
    };
    const nativeScope = message => ({folder:String(message.folder),uids:JSON.stringify(uids(message)),
        uidValidity:nativeValidity(),accountHashes:JSON.stringify([account()])});
    const reportError = error => {
        if (error?.mailboxNotified) return;
        if (error?.message === 'busy') { mountNotice(); label.textContent = reason(error); notice.hidden = false; }
        else show(reason(error),[],true);
    };
    const glyph = (name,label) => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'pw-row-action';
        button.setAttribute('aria-label',label); button.title = label;
        const svg = api.composerIcons?.[name];
        if (svg) { const template = document.createElement('template'); template.innerHTML = svg; button.append(template.content.cloneNode(true)); }
        else if (['trash-2','star'].includes(name)) button.dataset.pwRowIcon = name;
        else button.textContent = '◷';
        return button;
    };
    const rowActions = (scope,onDone,options = {}) => {
        if (typeof options === 'boolean') options = {reminder:options};
        const group = document.createElement('span'); group.className = 'pw-row-actions';
        if (typeof options.flagged === 'function') {
            const flag = glyph('star',''); flag.classList.add('pw-flag-action');
            const sync = () => {
                const set = !!options.flagged();
                flag.dataset.flagged = String(set);
                flag.setAttribute('aria-pressed',String(set));
                flag.setAttribute('aria-label',set ? t('Retirer le drapeau','Remove flag') : t('Ajouter un drapeau','Add flag'));
                flag.title = flag.getAttribute('aria-label');
            };
            flag.addEventListener('click',async event => {
                event.preventDefault(); event.stopPropagation(); if (!active() || flag.disabled) return;
                const params = scope(), wasSet = !!options.flagged(), rollback = options.setFlagged?.(!wasSet);
                flag.disabled = true; flag.setAttribute('aria-busy','true'); sync();
                try { await perform(params,wasSet ? 'unflag' : 'flag'); onDone?.(); }
                catch (error) { rollback?.(); reportError(error); }
                finally { flag.disabled = false; flag.removeAttribute('aria-busy'); sync(); }
            });
            group.append(flag); group.pwSync = sync; sync();
        }
        const trash = glyph('trash-2',t('Supprimer','Delete'));
        trash.addEventListener('click',async event => {
            event.preventDefault(); event.stopPropagation();
            const row = trash.closest('.messageListItem,.pw-global-row');
            if (!active() || stagedRows.has(row)) return;
            const pending = stageRows([row]);
            let result;
            try { result = await perform(scope(),'trash',{},pending); }
            catch (error) { reportError(error); }
            finally { if (!result?.confirmed || result.partial) pending.rollback(); }
            if (result?.confirmed) onDone?.();
        });
        group.append(trash);
        if (options.reminder) {
            const remind = glyph('clock',t('Me le rappeler','Remind me'));
            remind.classList.add('pw-remind-action');
            remind.setAttribute('aria-haspopup','dialog');
            remind.addEventListener('click',event => {
                event.preventDefault(); event.stopPropagation();
                if (!active() || busy || running) return;
                // A refresh or account change may recycle the row while the
                // picker is open. Capture the exact target before asking when.
                const params = scope(), row = remind.closest('.messageListItem,.pw-global-row');
                api.reminders?.choose?.(remind,async date => {
                    const pending = stageRows([row]);
                    try {
                        const result = await perform(params,'remind',{remindAt:date.toISOString()},pending);
                        if (!result.confirmed) throw new Error(result.failures?.[0]?.error || 'move');
                        onDone?.(); return {...result,count:result.confirmed,remindAt:date.toISOString()};
                    } catch (error) { pending.rollback(); throw error; }
                });
            });
            group.append(remind);
        }
        return group;
    };
    api.mailbox = {request,prepare,run,perform,reason,show,rowActions,nativeScope,uids,stageRows,refreshNative,
        reconcileRow:row => clearStage(row,true)};
    let nativeWrapped = false;
    const mountNative = vm => {
        if (vm.viewModelTemplateID !== 'MailMessageList' || vm.pwMailboxActions) return;
        vm.pwMailboxActions = true;
        const root = vm.viewModelDom;
        const list = vm.messageList, scroller = root.querySelector('.messageList > .b-content');
        let cancelRefresh;
        const refresh = () => {
            cancelRefresh?.();
            const route = location.hash, validity = nativeValidity();
            const rows = () => scroller.querySelectorAll('.messageListItem:not(.pw-row-pending)');
            const key = row => { const message = ko.dataFor(row); return message && JSON.stringify([message.folder,message.uid]); };
            let anchor;
            const before = list.subscribe(() => {
                if (!mobileList.matches || !scroller?.scrollTop || route !== location.hash) return;
                const top = scroller.getBoundingClientRect().top;
                const row = [...rows()].find(node => node.getBoundingClientRect().bottom > top);
                if (row) anchor = {key:key(row),top:row.getBoundingClientRect().top - top};
            },null,'beforeChange');
            const after = list.subscribe(() => {
                const saved = anchor;
                queueMicrotask(() => {
                    if (!root.isConnected || route !== location.hash) return;
                    if (list.page?.() > list.pageCount?.()) { vm.gotoPage(list.pageCount()); return; }
                    root.querySelectorAll('.messageListItem.pw-row-pending').forEach(row => clearStage(row,true));
                    if (!saved || validity !== nativeValidity()) return;
                    requestAnimationFrame(() => {
                        if (route !== location.hash || !scroller.clientHeight) return;
                        const row = [...rows()].find(node => key(node) === saved.key);
                        if (row) scroller.scrollTo({top:scroller.scrollTop + row.getBoundingClientRect().top
                            - scroller.getBoundingClientRect().top - saved.top,behavior:'instant'});
                    });
                });
            });
            // The native list debounces its collection notification by one turn.
            const loading = list.loading?.subscribe(value => {
                if (!value) setTimeout(() => { if (cancelRefresh === dispose) dispose(); },0);
            });
            const dispose = () => { before.dispose(); after.dispose(); loading?.dispose(); cancelRefresh = undefined; };
            cancelRefresh = dispose;
            list.reload(false,true);
            if (!list.loading?.()) setTimeout(() => { if (cancelRefresh === dispose) dispose(); },0);
        };
        refreshNativeList = refresh;
        const restore = group => {
            group.closest('.messageListItem')?.classList.remove('pw-has-row-actions');
            const home = group.pwNativeFlag;
            if (home?.flag && home.parent?.isConnected) home.parent.insertBefore(home.flag,home.next?.parentNode === home.parent ? home.next : null);
            group.remove();
        };
        const paint = () => {
            if (!active()) { root.querySelectorAll('.pw-row-actions').forEach(restore); return; }
            root.querySelectorAll('.messageListItem').forEach(row => {
                const message = window.ko?.dataFor?.(row);
                if (!message?.uid || !message.folder || row.querySelector('.pw-row-actions')) return;
                const folder = String(message.folder);
                // Trash uses the native permanent-delete confirmation, never our reversible shortcut.
                const isTrash = folder === rl.app.mailboxFolders?.().trash;
                if (!isTrash) {
                    const group = rowActions(() => nativeScope(window.ko.dataFor(row)),null,{reminder:/^inbox$/i.test(folder)});
                    const flag = row.querySelector('.flagParent');
                    if (flag) {
                        group.pwNativeFlag = {flag,parent:flag.parentNode,next:flag.nextSibling};
                        group.prepend(flag);
                    }
                    row.classList.add('pw-has-row-actions'); row.append(group);
                }
            });
        };
        let frame = 0;
        const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; paint(); }); };
        const observer = new MutationObserver(schedule); observer.observe(root,{childList:true,subtree:true});
        const themeObserver = new MutationObserver(schedule); themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['class']});
        const subscription = vm.messageList?.subscribe?.(schedule); paint();
        window.ko?.utils?.domNodeDisposal?.addDisposeCallback(root,() => {
            observer.disconnect(); themeObserver.disconnect(); subscription?.dispose?.(); cancelAnimationFrame(frame);
            cancelRefresh?.();
            if (refreshNativeList === refresh) refreshNativeList = undefined;
            root.querySelectorAll('.pw-row-actions').forEach(restore);
        });
        if (!nativeWrapped && typeof rl.app.moveMessagesToFolderType === 'function') {
            const native = rl.app.moveMessagesToFolderType;
            rl.app.moveMessagesToFolderType = function(type,folder,ids,permanent) {
                if (!active() || type !== 5 || permanent || !ids?.size
                    || [rl.app.mailboxFolders?.().trash,rl.app.mailboxFolders?.().spam].includes(folder))
                    return native.call(this,type,folder,ids,permanent);
                const pending = stageRows(nativeRows(folder,ids));
                return perform({folder,uids:JSON.stringify([...ids]),uidValidity:nativeValidity(),
                    accountHashes:JSON.stringify([account()])},'trash',{},pending)
                    .catch(error => { pending.rollback(); reportError(error); });
            };
            nativeWrapped = true;
        }
    };
    addEventListener('rl-view-model',({detail:vm}) => mountNative(vm));
})();
