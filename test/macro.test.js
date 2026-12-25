import test from 'node:test';
import assert from 'node:assert/strict';
import { famPayMacro } from '../public/shared/macro.js';

test('the macro for FamPay', () => {
  const file = JSON.parse(famPayMacro('https://example.com', '7.1.abc')), { macro } = file;
  assert.equal(file.macroExportVersion, 1);
  const [trigger] = macro.m_triggerList, [action, page] = macro.m_actionList, r = action.requestConfig;
  assert.deepEqual([macro.m_enabled, macro.m_triggerList.length, macro.m_actionList.length], [true, 1, 2]);
  assert.deepEqual([trigger.m_classType, trigger.m_packageNameList, trigger.m_excludeApps], ['NotificationTrigger', ['com.fampay.in'], false]);
  assert.deepEqual([action.m_classType, r.requestType, r.contentType, r.urlToOpen], ['HttpRequestAction', 1, 'text/plain', 'https://example.com/ingest/payment']);
  assert.deepEqual(r.headerParams, [{ paramName: 'Authorization', paramValue: 'Bearer 7.1.abc' }]);
  assert.equal(r.contentBodyText, '{not_title}\n{notification}');
  assert.deepEqual([page.m_classType, page.m_urlToOpen], ['OpenWebPageAction', 'https://example.com/#ask']);
  const ids = [macro.m_GUID, trigger.m_SIGUID, action.m_SIGUID, page.m_SIGUID];
  assert.ok(ids.every(Number.isSafeInteger)); assert.equal(new Set(ids).size, 4);
});
