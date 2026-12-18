const {
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  SlashCommandBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');

const DEFAULT_CATEGORIES = [
  ['general', 'القوانين العامة', 'القوانين الأساسية والاحترام داخل السيرفر', '📜', 0],
  ['chat', 'قوانين الدردشة', 'قوانين الكتابة والمحتوى والمحادثات', '💬', 1],
  ['voice', 'قوانين الصوتيات', 'قوانين الرومات الصوتية والفعاليات', '🎙️', 2],
  ['punishments', 'العقوبات والتنبيهات', 'نظام التنبيهات والعقوبات المعتمد', '⚖️', 3],
];
const DEFAULT_RULES = [
  ['general', 'الاحترام المتبادل', 'يُمنع الإساءة أو التنمر أو العنصرية أو التمييز بأي شكل. احترم جميع الأعضاء والإدارة.', 0],
  ['general', 'الالتزام بالأنظمة', 'يُمنع استغلال الثغرات أو التحايل على أنظمة Discord أو أنظمة السيرفر.', 1],
  ['chat', 'منع الإزعاج', 'يُمنع التكرار المزعج، الإغراق، المنشنات العشوائية، والروابط غير المرغوبة.', 0],
  ['chat', 'المحتوى الممنوع', 'يُمنع نشر المحتوى المخالف للقوانين أو الآداب العامة أو حقوق الآخرين.', 1],
  ['voice', 'احترام المتحدثين', 'يُمنع رفع الأصوات أو تشغيل أصوات مزعجة أو تسجيل الآخرين دون إذنهم.', 0],
  ['punishments', 'التدرج في العقوبات', 'تُحدد العقوبة بحسب نوع المخالفة وتكرارها، ويحق للإدارة تشديدها عند الضرورة.', 0],
];
const SUPPORT_GUILD_ID = '1553488665941115052';
const COMMANDS_PANEL_IMAGE = 'https://raw.githubusercontent.com/abdallah20132025-byte/44/main/assets/commands-panel.png';
const SUPPORT_CATEGORIES = [
  ['support-core', 'الهوية والاحترام', 'أساسيات التعامل داخل مجتمع الدعم الفني', '🛡️', 0],
  ['support-tickets', 'نظام التذاكر', 'ضوابط فتح التذاكر والتعاون مع فريق الدعم', '🎫', 1],
  ['support-security', 'الأمان والخصوصية', 'حماية الحسابات والبيانات والروابط', '🔐', 2],
  ['support-content', 'المحتوى والمشاركة', 'ضوابط الملفات والروابط والاقتراحات', '📚', 3],
  ['support-staff', 'الإدارة والعقوبات', 'الصلاحيات والتصعيد والعقوبات', '⚖️', 4],
];
const SUPPORT_RULES = [
  ['support-core', 'الاحترام خط أحمر', 'يُمنع السب أو التنمر أو العنصرية أو الاستفزاز أو التقليل من أي عضو أو من فريق الدعم. الاختلاف يُناقش بأدب.', 0],
  ['support-core', 'التزم بموضوع السيرفر', 'هذا السيرفر مخصص للدعم الفني والمساعدة. يمنع تحويل القنوات إلى دردشة عشوائية أو نشر محتوى لا علاقة له بالمجتمع.', 1],
  ['support-tickets', 'تذكرة واحدة لكل مشكلة', 'افتح تذكرة واحدة للمشكلة نفسها، ولا تكرر التذاكر أو ترفعها بالمنشن. التكرار قد يؤدي إلى إغلاق التذاكر المكررة.', 0],
  ['support-tickets', 'اكتب التفاصيل بوضوح', 'اذكر المشكلة والخطوات التي سببتها ورسالة الخطأ وصورة أو سجلًا عند الحاجة. لا ترسل كلمات مختصرة مثل «مشكلة» فقط.', 1],
  ['support-tickets', 'لا تطلب صلاحيات أو تجاوزات', 'يُمنع طلب رتبة أو صلاحية إدارية أو تجاوز نظام الحماية داخل التذكرة. الطلبات الاستثنائية تُرفع للإدارة فقط.', 2],
  ['support-tickets', 'احترم وقت فريق الدعم', 'لا تضغط على أعضاء الفريق ولا تكرر الرسائل. إذا لم تُحل المشكلة، استخدم الرد داخل التذكرة لطلب التصعيد.', 3],
  ['support-security', 'ممنوع نشر الأسرار', 'لا ترسل كلمات المرور أو رموز التحقق أو مفاتيح API أو التوكنات أو بيانات الدفع داخل التذاكر أو القنوات.', 0],
  ['support-security', 'تحقق من الروابط والملفات', 'يُمنع نشر ملفات مجهولة أو روابط مختصرة مشبوهة أو أدوات سرقة الحسابات أو البرمجيات الضارة. أي رابط مشكوك فيه يُحذف ويُبلغ عنه.', 1],
  ['support-security', 'حماية الخصوصية', 'يُمنع نشر معلومات شخصية أو محادثات خاصة أو صور أعضاء دون موافقتهم. احذف البيانات الحساسة من لقطات الشاشة قبل إرسالها.', 2],
  ['support-content', 'المحتوى الممنوع', 'يُمنع المحتوى الإباحي أو العنيف أو الكراهية أو الاحتيال أو القرصنة أو انتهاك حقوق الملكية الفكرية.', 0],
  ['support-content', 'منع الإزعاج والمنشنات', 'يُمنع السبام والتكرار والمنشن الجماعي واستغلال الأوامر أو البوتات لإزعاج الأعضاء.', 1],
  ['support-content', 'الإعلانات بموافقة فقط', 'يُمنع الإعلان عن سيرفرات أو خدمات أو حسابات أو روابط خارجية دون موافقة الإدارة المسبقة.', 2],
  ['support-staff', 'قرارات الإدارة ملزمة', 'تُحترم توجيهات الإدارة وفريق الدعم ما دامت ضمن النظام. يمكن طلب مراجعة القرار بأدب عبر تذكرة خاصة.', 0],
  ['support-staff', 'التدرج في العقوبات', 'قد تشمل العقوبة التنبيه أو الكتم أو الطرد أو الحظر أو سحب الرتب، ويُحدد الإجراء حسب خطورة المخالفة وتكرارها.', 1],
  ['support-staff', 'التبليغ الآمن', 'أبلغ الإدارة عن المخالفات عبر تذكرة، ولا تنشر اتهامات أو معلومات الضحية في القنوات العامة.', 2],
];

function now() { return Date.now(); }
function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rules_settings (
      guild_id TEXT PRIMARY KEY,
      enabled INTEGER DEFAULT 1,
      title TEXT DEFAULT 'قوانين السيرفر | Server Rules',
      description TEXT DEFAULT 'اختر قسمًا من القائمة لعرض قوانينه.',
      image_url TEXT,
      color TEXT DEFAULT '#F97316',
      panel_channel_id TEXT,
      panel_message_id TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rules_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      category_key TEXT NOT NULL,
      label TEXT NOT NULL,
      description TEXT NOT NULL,
      emoji TEXT DEFAULT '📜',
      enabled INTEGER DEFAULT 1,
      position INTEGER DEFAULT 0,
      UNIQUE(guild_id, category_key)
    );
    CREATE TABLE IF NOT EXISTS rules_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      category_key TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      enabled INTEGER DEFAULT 1,
      position INTEGER DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_rules_categories ON rules_categories(guild_id, enabled, position);
    CREATE INDEX IF NOT EXISTS idx_rules_entries ON rules_entries(guild_id, category_key, enabled, position);
  `);
}
function settings(db, guildId) {
  let s = db.prepare('SELECT * FROM rules_settings WHERE guild_id=?').get(guildId);
  if (!s) {
    db.prepare('INSERT INTO rules_settings(guild_id,updated_at) VALUES (?,?)').run(guildId, now());
    s = db.prepare('SELECT * FROM rules_settings WHERE guild_id=?').get(guildId);
  }
  return s;
}
function updateSettings(db, guildId, values) {
  settings(db, guildId);
  const allowed = ['enabled','title','description','image_url','color','panel_channel_id','panel_message_id'];
  const entries = Object.entries(values).filter(([k]) => allowed.includes(k));
  if (!entries.length) return settings(db, guildId);
  db.prepare(`UPDATE rules_settings SET ${entries.map(([k]) => `${k}=@${k}`).join(',')},updated_at=@updated_at WHERE guild_id=@guild_id`).run({guild_id:guildId, updated_at:now(), ...Object.fromEntries(entries)});
  return settings(db, guildId);
}
function seedDefaults(db, guildId) {
  settings(db, guildId);
  const support = guildId === SUPPORT_GUILD_ID;
  const hasCategories = Boolean(db.prepare('SELECT 1 FROM rules_categories WHERE guild_id=? LIMIT 1').get(guildId));
  if (support && !hasCategories) updateSettings(db, guildId, {title:'قوانين الدعم الفني | Support Rules', description:'اقرأ القواعد قبل فتح أي تذكرة أو مشاركة محتوى.', color:'#8B5CF6'});
  const cat = db.prepare('INSERT OR IGNORE INTO rules_categories(guild_id,category_key,label,description,emoji,position) VALUES (?,?,?,?,?,?)');
  for (const row of (support ? SUPPORT_CATEGORIES : DEFAULT_CATEGORIES)) cat.run(guildId, ...row);
  const entry = db.prepare('SELECT id FROM rules_entries WHERE guild_id=? LIMIT 1').get(guildId);
  if (!entry) {
    const add = db.prepare('INSERT INTO rules_entries(guild_id,category_key,title,content,position) VALUES (?,?,?,?,?)');
    for (const row of (support ? SUPPORT_RULES : DEFAULT_RULES)) add.run(guildId, ...row);
  }
}
function categories(db, guildId) { return db.prepare('SELECT * FROM rules_categories WHERE guild_id=? AND enabled=1 ORDER BY position,id').all(guildId); }
function entries(db, guildId, key) { return db.prepare('SELECT * FROM rules_entries WHERE guild_id=? AND category_key=? AND enabled=1 ORDER BY position,id').all(guildId, key); }
function validKey(value) { return /^[a-z0-9_-]{2,40}$/.test(value); }
function validColor(value) { return /^#[0-9A-F]{6}$/i.test(value); }
function panelEmbed(s, guild) {
  const e = new EmbedBuilder().setColor(validColor(s.color) ? s.color : '#F97316').setTitle(s.title).setDescription(s.description).setFooter({text:`${guild.name} • نظام القوانين`}).setTimestamp();
  if (s.image_url) e.setImage(s.image_url);
  return e;
}
function panelComponents(db, guildId) {
  const cats = categories(db, guildId).slice(0, 25);
  const menu = new StringSelectMenuBuilder().setCustomId('rules_category').setPlaceholder('اختر قسمًا لعرض قوانينه').addOptions(cats.map(c => new StringSelectMenuOptionBuilder().setLabel(c.label.slice(0,100)).setDescription(c.description.slice(0,100)).setValue(c.category_key).setEmoji(c.emoji || '📜')));
  return [new ActionRowBuilder().addComponents(menu)];
}
function categoryEmbed(db, guild, key) {
  const cat = categories(db, guild.id).find(c => c.category_key === key);
  if (!cat) return null;
  const rows = entries(db, guild.id, key);
  const description = rows.length ? rows.map((r, i) => `**${i + 1}. ${r.title}**\n${r.content}`).join('\n\n') : 'لا توجد قوانين مضافة لهذا القسم حتى الآن.';
  return new EmbedBuilder().setColor('#F97316').setTitle(`${cat.emoji || '📜'} ${cat.label}`).setDescription(description.slice(0,4096)).setFooter({text:`${guild.name} • للعودة اختر قسمًا آخر`}).setTimestamp();
}
function commands() {
  return [
    new SlashCommandBuilder().setName('rules-setup').setDescription('إعداد نظام القوانين وإنشاء الأقسام الافتراضية').setDefaultMemberPermissions(32),
    new SlashCommandBuilder().setName('rules-panel').setDescription('نشر لوحة القوانين التفاعلية في القناة الحالية').setDefaultMemberPermissions(32),
    new SlashCommandBuilder().setName('rules-config').setDescription('تخصيص عنوان لوحة القوانين ووصفها وصورتها ولونها').setDefaultMemberPermissions(32).addStringOption(o=>o.setName('title').setDescription('عنوان اللوحة').setRequired(false)).addStringOption(o=>o.setName('description').setDescription('الوصف الظاهر أعلى اللوحة').setRequired(false)).addStringOption(o=>o.setName('image').setDescription('رابط الصورة الاختياري').setRequired(false)).addStringOption(o=>o.setName('color').setDescription('اللون HEX مثل #F97316').setRequired(false)),
    new SlashCommandBuilder().setName('rules-add-category').setDescription('إضافة قسم جديد إلى قائمة القوانين').setDefaultMemberPermissions(32).addStringOption(o=>o.setName('key').setDescription('معرف إنجليزي مثل chat').setRequired(true)).addStringOption(o=>o.setName('label').setDescription('اسم القسم').setRequired(true)).addStringOption(o=>o.setName('description').setDescription('وصف القسم').setRequired(true)).addStringOption(o=>o.setName('emoji').setDescription('إيموجي القسم').setRequired(false)),
    new SlashCommandBuilder().setName('rules-add').setDescription('إضافة قانون إلى قسم عبر نموذج أو نص مباشر').setDefaultMemberPermissions(32).addStringOption(o=>o.setName('category').setDescription('معرف القسم مثل general أو chat').setRequired(true)).addStringOption(o=>o.setName('title').setDescription('عنوان القانون').setRequired(true)).addStringOption(o=>o.setName('content').setDescription('النص المباشر؛ اتركه فارغًا لفتح النموذج').setRequired(false)),
    new SlashCommandBuilder().setName('rules-list').setDescription('عرض أقسام القوانين وعدد القوانين في كل قسم').setDefaultMemberPermissions(32),
  ].map(c=>c.toJSON());
}
function isAdmin(i) { return i.memberPermissions?.has(32); }
async function handleCommand(i) {
  const db = i.client.db;
  if (!isAdmin(i) && ['rules-setup','rules-panel','rules-config','rules-add-category','rules-add','rules-list'].includes(i.commandName)) return i.reply({content:'❌ هذا الأمر مخصص لإدارة السيرفر.',ephemeral:true});
  seedDefaults(db, i.guild.id);
  if (i.commandName === 'rules-setup') { const s=settings(db,i.guild.id); const msg=await i.channel.send({embeds:[panelEmbed(s,i.guild)],components:panelComponents(db,i.guild.id)}); updateSettings(db,i.guild.id,{panel_channel_id:i.channel.id,panel_message_id:msg.id}); return i.reply({content:`✅ تم نشر لوحة القوانين علنًا في هذه القناة: ${msg}`,ephemeral:true}); }
  if (i.commandName === 'rules-panel') { const s=updateSettings(db,i.guild.id,{enabled:1,panel_channel_id:i.channel.id}); const msg=await i.channel.send({embeds:[panelEmbed(s,i.guild)],components:panelComponents(db,i.guild.id)}); updateSettings(db,i.guild.id,{panel_message_id:msg.id}); return i.reply({content:`✅ تم إرسال لوحة القوانين: ${msg}`,ephemeral:true}); }
  if (i.commandName === 'rules-config') { const values={}; const title=i.options.getString('title'),desc=i.options.getString('description'),image=i.options.getString('image'),color=i.options.getString('color'); if(title) values.title=title.slice(0,256); if(desc) values.description=desc.slice(0,4096); if(image){try{const u=new URL(image);if(!['http:','https:'].includes(u.protocol))throw new Error();values.image_url=image.slice(0,2000);}catch{return i.reply({content:'❌ رابط الصورة يجب أن يبدأ بـ http أو https.',ephemeral:true});}} if(color&&!validColor(color))return i.reply({content:'❌ اللون يجب أن يكون بصيغة HEX مثل #F97316.',ephemeral:true}); if(color)values.color=color; const s=updateSettings(db,i.guild.id,values); return i.reply({content:`✅ تم حفظ إعدادات القوانين.\nالعنوان: ${s.title}\nالصورة: ${s.image_url?'مفعلة':'غير مفعلة'}\nالأقسام: ${categories(db,i.guild.id).length}`,ephemeral:true}); }
  if (i.commandName === 'rules-add-category') { const key=i.options.getString('key').toLowerCase().trim(), label=i.options.getString('label').trim().slice(0,100), desc=i.options.getString('description').trim().slice(0,100), emoji=(i.options.getString('emoji')||'📜').trim().slice(0,32); if(!validKey(key)||!label||!desc)return i.reply({content:'❌ تحقق من المعرف الإنجليزي والاسم والوصف.',ephemeral:true}); db.prepare('INSERT INTO rules_categories(guild_id,category_key,label,description,emoji,position) VALUES (?,?,?,?,?,?) ON CONFLICT(guild_id,category_key) DO UPDATE SET label=?,description=?,emoji=?').run(i.guild.id,key,label,desc,emoji,categories(db,i.guild.id).length,key,label,desc,emoji); return i.reply({content:`✅ تمت إضافة/تحديث قسم **${label}**.`,ephemeral:true}); }
  if (i.commandName === 'rules-add') { const key=i.options.getString('category').toLowerCase().trim(), title=i.options.getString('title').trim().slice(0,200), direct=i.options.getString('content'); if(!categories(db,i.guild.id).some(c=>c.category_key===key))return i.reply({content:'❌ هذا القسم غير موجود. استخدم /rules-list أولًا.',ephemeral:true}); if(!direct) return i.showModal(new ModalBuilder().setCustomId(`rules_modal_add:${key}`).setTitle('إضافة قانون جديد').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('rule_title').setLabel('عنوان القانون').setValue(title).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(200)),new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('rule_content').setLabel('نص القانون').setPlaceholder('اكتب القانون بالتفصيل هنا...').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(3500)))); const content=direct.trim().slice(0,3500); if(!content)return i.reply({content:'❌ نص القانون لا يمكن أن يكون فارغًا.',ephemeral:true}); return insertEntry(i,db,key,title,content); }
  if (i.commandName === 'rules-list') { const rows=categories(db,i.guild.id).map(c => (c.emoji||'📜')+' **'+c.label+'** — `'+c.category_key+'` — '+entries(db,i.guild.id,c.category_key).length+' قوانين'); return i.reply({content:`📚 **أقسام القوانين**\n${rows.join('\n')||'لا توجد أقسام.'}`,ephemeral:true}); }
}
function insertEntry(i, db, key, title, content) { const pos=db.prepare('SELECT COUNT(*) AS n FROM rules_entries WHERE guild_id=? AND category_key=?').get(i.guild.id,key).n; db.prepare('INSERT INTO rules_entries(guild_id,category_key,title,content,position) VALUES (?,?,?,?,?)').run(i.guild.id,key,title.slice(0,200),content.slice(0,3500),pos); return i.reply({content:`✅ تمت إضافة القانون إلى قسم **${key}**.\nالعنوان: **${title.slice(0,200)}**`,ephemeral:true}); }
async function handleModal(i) { if (!i.customId.startsWith('rules_modal_add:')) return; if (!isAdmin(i)) return i.reply({content:'❌ لم تعد تملك صلاحية إدارة السيرفر.',ephemeral:true}); const db=i.client.db, key=i.customId.slice('rules_modal_add:'.length), title=i.fields.getTextInputValue('rule_title').trim(), content=i.fields.getTextInputValue('rule_content').trim(); if(!categories(db,i.guild.id).some(c=>c.category_key===key))return i.reply({content:'❌ هذا القسم غير موجود حاليًا.',ephemeral:true}); if(!title||!content)return i.reply({content:'❌ العنوان ونص القانون مطلوبان.',ephemeral:true}); return insertEntry(i,db,key,title,content); }
async function handleSelect(i) { if (i.customId !== 'rules_category') return; const embed=categoryEmbed(i.client.db,i.guild,i.values[0]); if(!embed)return i.reply({content:'❌ هذا القسم غير متاح حاليًا.',ephemeral:true}); return i.reply({embeds:[embed],ephemeral:true}); }
module.exports={ensureSchema,commands,seedDefaults,handleCommand,handleModal,handleSelect,settings,panelEmbed,panelComponents};
