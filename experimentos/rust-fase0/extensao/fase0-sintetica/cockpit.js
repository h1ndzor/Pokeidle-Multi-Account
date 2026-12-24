'use strict';
chrome.storage.local.get(['conta', 'nonce', 'em'], r => { document.getElementById('v').textContent = JSON.stringify(r); });
