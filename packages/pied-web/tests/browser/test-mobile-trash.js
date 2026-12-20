// Use a real touch on the plugin and a debounced Knockout list with fictional transport.
const page = await browser.getPage('nextsnapmail-mobile-trash');
page.setDefaultTimeout(7500);
await page.bringToFront();
await page.setViewportSize({width:390,height:700});
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
const url = 'http://127.0.0.1:8876/.local-work/images-native-preview.html?mode=list&shell=1&listOnly=1&accounts=1&feedDefault=inbox';
const check = (name, value) => { if (!value) throw Error(name); console.log('PASS ' + name); };
const open = async (target = url) => {
    await page.goto(target);
    await page.waitForSelector('.messageListItem > .pw-row-actions');
    await page.waitForFunction(() => {
        const content = document.querySelector('.messageList > .b-content');
        return content.clientHeight > 0 && content.scrollHeight > content.clientHeight;
    });
    await page.evaluate(async () => {
        await document.fonts.ready;
        window.trashList = document.querySelector('.messageList > .b-content');
        window.trashTarget = demoRows[5];
        window.trashAnchor = demoRows[3];
        window.trashReloads = [];
        mailboxFixtureDelay = 270;
        messageList.page = ko.observable(3);
        messageList.pageCount(3);
        messageList.extend({debounce:0});
        messageList.reload = (resetPage,clearCache) => {
            trashReloads.push([resetPage,clearCache]);
            if (resetPage) messageList.page(1);
            messageList.loading(true);
            setTimeout(() => {
                // A fresh collection can also gain a row ahead of the visible ones.
                // Preserve identity across replacement, as in native MessageList.
                const models = demoMessages.filter(m => m !== demoMessages[5]).map(m => ({...m}));
                models.unshift({...models[0],uid:100});
                messageList(Object.assign(models,{folder:'INBOX',search:''}));
                messageList.loading(false);
            },50);
        };
        messageList.subscribe(models => {
            const group = trashTarget.parentElement;
            if (!group || !models.some(m => m.uid === 100)) return;
            const replacements = models.map(message => {
                const row = (demoRows[message.uid - 1] || demoRows[0]).cloneNode(true);
                row.querySelector('.pw-row-actions')?.remove();
                row.classList.remove('pw-has-row-actions');
                ko.applyBindingAccessorsToNode(row,{css:() => ({checked:message.checked()})},message);
                return row;
            });
            [...group.querySelectorAll('.messageListItem')].forEach(row => ko.removeNode(row));
            group.append(...replacements);
        });
    });
    await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const offset = node => node.getBoundingClientRect().top - trashList.getBoundingClientRect().top;
        trashList.scrollTo({top:trashList.scrollTop + offset(trashAnchor) + 8,behavior:'instant'});
        window.trashBefore = {anchor:offset(trashAnchor),next:offset(demoRows[6]),height:trashTarget.getBoundingClientRect().height};
    });
};
const touch = async (target,dx = 0) => {
    const r = await target.boundingBox();
    const point = {x:r.x+(dx ? 24 : r.width/2),y:r.y+r.height/2};
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    if (dx) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,x:point.x+dx}]});
    await page.waitForTimeout(80);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
};
const row = page.locator('.messageListItem').nth(5);
try {
    await open(url.replace('feedDefault=inbox','feedDefault=feed'));
    await page.evaluate(() => {
        trashTarget.animate = (frames, options) => {
            const animation = Element.prototype.animate.call(trashTarget,frames,options);
            animation.currentTime = options.duration / 2;
            window.trashMidHeight = trashTarget.getBoundingClientRect().height;
            animation.currentTime = 0;
            return animation;
        };
    });
    await touch(row.locator('[data-pw-row-icon="trash-2"]'));
    await page.waitForFunction(() => mailboxFixtureCalls.some(call => call.operation === 'prepare'));
    check('Trash leaves the following message at the same height while waiting',await page.evaluate(() => trashTarget.inert
        && trashTarget.getAttribute('aria-hidden') === 'true' && trashTarget.getBoundingClientRect().height === trashBefore.height
        && Math.abs(demoRows[6].getBoundingClientRect().top - trashList.getBoundingClientRect().top - trashBefore.next) < 1));
    await page.waitForFunction(() => typeof window.trashMidHeight === 'number');
    check('A confirmed Trash collapses gradually',await page.evaluate(() => trashMidHeight < trashBefore.height - 4 && trashMidHeight > 4));
    await page.waitForFunction(() => trashReloads.length === 1 && messageList().some(m => m.uid === 100));
    await page.waitForFunction(() => !trashAnchor.isConnected);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    check('Fresh native results keep page three and the visible message anchor',await page.evaluate(() => {
        const anchor = [...trashList.querySelectorAll('.messageListItem')].find(row => ko.dataFor(row).uid === 4);
        return messageList.page() === 3 && trashReloads.length === 1 && trashReloads[0].join() === 'false,true'
            && Math.abs(anchor.getBoundingClientRect().top - trashList.getBoundingClientRect().top - trashBefore.anchor) < 2;
    }));
    check('The existing Undo is available for a confirmed move',await page.locator('.pw-mailbox-notice button').first().isVisible());

    await open();
    await page.evaluate(() => mailboxFixtureFailure = 'changed');
    await touch(row.locator('.subjectParent'),145);
    await page.waitForFunction(() => mailboxFixtureCalls.some(call => call.operation === 'prepare'));
    check('A completed swipe stages the exact row and does not open a different one',await page.evaluate(() =>
        mailboxFixtureCalls[0].uids === '[6]' && trashTarget.inert && listVM.selector.selectedItem().uid === 1));
    await page.waitForFunction(() => document.querySelector('.pw-mailbox-notice')?.dataset.state === 'error');
    check('A refused move restores that row with no vertical movement',await page.evaluate(() =>
        !trashTarget.inert && !trashTarget.hasAttribute('aria-hidden') && !trashReloads.length
        && Math.abs(demoRows[6].getBoundingClientRect().top - trashList.getBoundingClientRect().top - trashBefore.next) < 1));

    await open();
    await page.evaluate(async () => {
        const source = await (await fetch('/app/snappymail/v/2.38.2/static/js/app.js')).text();
        const start = source.indexOf('createCommandDeleteHelper = () =>');
        const end = source.indexOf('\n\n\t\t\tthis.msgDefaultAction',start);
        if (start < 0 || end < 0) throw Error('Review the native reader Trash command');
        const right = document.getElementById('rl-right');
        const message = ko.observable(demoMessages[5]);
        message.subscribe(value => right.classList.toggle('message-selected',!!value));
        const command = Function('createCommand','currentMessage','FolderUserStore','FolderType','UNUSED_OPTION_VALUE',
            'const ' + source.slice(start,end) + '\nreturn createCommandDeleteHelper();').call({messageVisible:() => true},
            execute => execute,message,{trashFolder:() => 'Trash'},{Trash:5},'unused');
        right.classList.add('message-selected');
        command();
    });
    check('Deleting from the native reader returns to the same part of the list immediately',await page.evaluate(() =>
        !document.getElementById('rl-right').classList.contains('message-selected') && trashTarget.inert
        && Math.abs(demoRows[6].getBoundingClientRect().top - trashList.getBoundingClientRect().top - trashBefore.next) < 1));

    await page.emulateMedia({reducedMotion:'reduce'});
    await open();
    await page.evaluate(() => {
        window.collapseAnimations = 0;
        trashTarget.animate = () => { ++collapseAnimations; throw Error('Unexpected animation'); };
        listVM.gotoPage = page => messageList.page(page);
        listVM.messageList.pageCount(2);
    });
    await touch(row.locator('[data-pw-row-icon="trash-2"]'));
    await page.waitForFunction(() => messageList.page() === 2);
    check('Reduced motion skips the animation and an unavailable last page falls back one page',await page.evaluate(() =>
        collapseAnimations === 0 && trashReloads[0].join() === 'false,true'));

    await page.emulateMedia({reducedMotion:'no-preference'});
    const globalUrl = url.replace('accounts=1&feedDefault=inbox','accounts=2');
    await page.goto(globalUrl);
    await page.waitForSelector('.pw-global-row');
    await page.evaluate(() => {
        const request = mailboxFixtureRequest;
        const target = document.querySelector('.pw-global-row').pwItem;
        window.globalTrashTarget = target.uid;
        mailboxFixtureRequest = (params,callback) => {
            if (params.operation !== 'global') return request(params,callback);
            const items = feedGlobalItems.filter(item => item.uid !== target.uid || item._pwAccountHash !== target._pwAccountHash);
            setTimeout(() => callback(0,{Result:{items,accounts:[]}}),500);
            return true;
        };
    });
    await page.locator('.pw-global-row').first().locator('[data-pw-row-icon="trash-2"]').click();
    await page.waitForFunction(() => document.querySelector('.pw-global-rows').getAttribute('aria-busy') === 'true');
    check('The global Feed refresh keeps the confirmed row hidden without a loading banner',await page.evaluate(() =>
        !document.querySelector('.pw-global-status').textContent && getComputedStyle(document.querySelector('.pw-row-pending')).display === 'none'));
    await page.waitForFunction(() => [...document.querySelectorAll('.pw-global-row')].every(row => row.pwItem.uid !== globalTrashTarget));

    await page.goto(globalUrl);
    await page.waitForSelector('.pw-global-row');
    await page.evaluate(() => rl.mailUi.onSearch('fixture'));
    await page.waitForFunction(() => document.querySelector('.pw-global-pager').textContent.includes('1 / 3'));
    await page.locator('.pw-global-pager button').last().click();
    await page.waitForFunction(() => document.querySelector('.pw-global-pager').textContent.includes('2 / 3'));
    await page.locator('.pw-global-row').first().locator('[data-pw-row-icon="trash-2"]').click();
    await page.waitForFunction(() => mailboxFixtureCalls.filter(call => call.operation === 'search').length === 3);
    await page.waitForFunction(() => document.querySelector('.pw-global-rows').getAttribute('aria-busy') === 'false');
    check('Workspace search keeps its current page and refreshes it with a fresh search token',await page.evaluate(() => {
        const searches = mailboxFixtureCalls.filter(call => call.operation === 'search');
        return searches.map(call => call.offset).join() === '0,50,50' && !searches[2].searchToken
            && !document.querySelector('.pw-row-pending');
    }));
} finally {
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await cdp.detach();
}
