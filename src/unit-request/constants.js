'use strict';

const IDS = Object.freeze({
  requestButton: 'unit:request',
  requestModal: 'unit:modal:request',
  acceptButtonPrefix: 'unit:accept:',
  rejectButtonPrefix: 'unit:reject:',
  acceptModalPrefix: 'unit:modal:accept:',
  rejectModalPrefix: 'unit:modal:reject:',
  builder: Object.freeze({
    add: 'unit:qbuilder:add',
    clear: 'unit:qbuilder:clear',
    done: 'unit:qbuilder:done',
    remove: 'unit:qbuilder:remove',
    modal: 'unit:qbuilder:modal',
  }),
});

const LIMITS = Object.freeze({
  maxQuestions: 5,
  modalTitle: 45,
  questionLabel: 45,
  questionPlaceholder: 100,
  embedTitle: 256,
  embedDescription: 4000,
  embedFieldName: 256,
  embedFieldValue: 1024,
  reviewAnswer: 900,
  footer: 2048,
  buttonLabel: 80,
  nickname: 32,
  logTemplate: 4000,
  dmTemplate: 2000,
  imageBytes: 8 * 1024 * 1024,
  imageDownloadTimeoutMs: 10000,
  imageCheckTimeoutMs: 8000,
});

const GRANT_MODES = Object.freeze(['role', 'nickname', 'both', 'none']);
const IMAGE_POSITIONS = Object.freeze(['image', 'thumbnail']);
const BUTTON_STYLES = Object.freeze(['primary', 'secondary', 'success', 'danger']);

module.exports = { IDS, LIMITS, GRANT_MODES, IMAGE_POSITIONS, BUTTON_STYLES };
