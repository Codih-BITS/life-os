// The MacroDroid macro that passes FamPay's notifications on, ready to import.
// MacroDroid does not document its files. This is an export of a macro that works, so change it only by comparing it with a new export.

const id = () => -Math.floor(Math.random() * Number.MAX_SAFE_INTEGER) - 1;
/** What every trigger and action has. */
const step = (type) => ({ constraintsCollapsed: false, disableLogging: false, m_comment: '', m_constraintList: [], m_isDisabled: false, m_isOrCondition: false, m_SIGUID: id(), m_classType: type });

/** The text of the file. The token in it is private: it can add data to the person's account. */
export const famPayMacro = (origin, token) => JSON.stringify({ globalVariables: [], macroExportVersion: 1, macro: {
  aiGenerated: 0, breakpoints: [], descriptionCollapsed: false, disabledTimestamp: 0, exportedActionBlocks: [], exportedSharedScenes: [],
  forceEvenIfNotEnabledTimestamp: 0, isActionBlock: false, isExtra: false, isFavourite: false, isPinned: false, lastEditedTimestamp: Date.now(),
  localVariableSeparators: [], localVariables: [], localVarsAlphabetical: true, loggingLevel: 0, m_GUID: id(), m_category: 'Uncategorized',
  m_completed: true, m_constraintList: [], m_description: '', m_enabled: true, m_excludeLog: false, m_headingColor: 0, m_isOrCondition: false,
  m_name: 'FamPay to LIFE OS',
  m_triggerList: [{ ...step('NotificationTrigger'),
    enableRegex: false, ignoreCase: true, m_applicationNameList: ['FamApp'], m_exactMatch: false, m_excludeApps: false, m_excludes: false,
    m_ignoreOngoing: false, m_option: 0, m_packageNameList: ['com.fampay.in'], m_soundOption: 0, m_supressMultiples: true, m_textContent: '',
    matchOptionMessage: 0, matchOptionTitle: 0, separateTitleAndMessage: false,
  }],
  m_actionList: [{ ...step('HttpRequestAction'), requestConfig: {
    allFilesAccessPath: '', allowAnyCertificate: false, basicAuthEnabled: false, basicAuthPassword: '', basicAuthUsername: '', blockNextAction: true,
    clientCertEnabled: false, clientCertKeyStoreDisplayName: '', clientCertKeyStoreUri: '', clientCertPassword: '', contentBodyDynamicFileName: '',
    contentBodyFileDisplayName: '', contentBodyFileUri: '', contentBodyFolderDisplayName: '', contentBodyFolderUri: '', contentBodySource: 0,
    contentBodyText: '{not_title}\n{notification}', contentType: 'text/plain', followRedirects: true,
    headerParams: [{ paramName: 'Authorization', paramValue: 'Bearer ' + token }], localFileUri: '', maxTotalDurationSeconds: 3600, prettifyJson: false,
    proxyEnabled: false, proxyHost: '', proxyPort: 8080, proxyType: 0, queryParams: [], requestTimeOutSeconds: 30, requestType: 1,
    saveResponseAllFilesAccessPath: '', saveResponseFileName: '', saveResponseFolderPathDisplayName: '', saveResponseFolderPathUri: '',
    saveResponseType: 0, saveResponseUseAllFilesAccess: false, saveReturnCodeToVariable: false, saveReturnHeadersToVariable: false,
    urlToOpen: origin + '/ingest/payment', useAllFilesAccess: false, useLocalFileUri: false, useStaticContentBodyFile: true,
  } }, { ...step('OpenWebPageAction'), // asks what the payment was for
    allowAnyCertificate: false, allowLinkOpenedTriggers: false, blockNextAction: false, m_disableUrlEncode: false, m_httpGet: false, m_urlToOpen: origin + '/#ask',
  }],
} });
