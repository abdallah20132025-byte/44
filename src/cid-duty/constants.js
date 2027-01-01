'use strict';

const COLORS = {
  NAVY: 0x0b1325,
  GOLD: 0xd4af37,
};

const DECOR = {
  DIAMOND: '「 ◈ 」',
  STAR: '「 ✦ 」',
};

const UNIT_TYPES = {
  direct: {
    key: 'direct',
    label: 'مباشرة',
    title: 'وحدة مباشرة',
    description: 'الوحدة الميدانية المباشرة',
  },
  indirect: {
    key: 'indirect',
    label: 'غير مباشرة',
    title: 'وحدة غير مباشرة',
    description: 'الوحدة المساندة غير المباشرة',
  },
};

const IDS = {
  panelLoginDirect: 'cid-duty:login:direct',
  panelLoginIndirect: 'cid-duty:login:indirect',
  panelLogout: 'cid-duty:logout',
  loginModalPrefix: 'cid-duty:login-modal:',
  rosterRefresh: 'cid-duty:roster:refresh',
};

const LIMITS = {
  unit: 100,
  maxHistory: 1000,
  rosterField: 1024,
};

module.exports = { COLORS, DECOR, UNIT_TYPES, IDS, LIMITS };
