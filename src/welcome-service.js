'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const welcome = require('./welcome');
const { renderWelcomeCard } = require('./welcome-card');

const TEXT_CHANNEL_TYPES=[ChannelType.GuildText,ChannelType.GuildAnnouncement];
const ADMIN=PermissionFlagsBits.ManageGuild;
const SUPPORT_GUILD_ID='1553488665941115052';
const commands=[
  new SlashCommandBuilder().setName('welcome-config').setDescription('ضبط الترحيب والقناة والبطاقة والرسالة الخاصة والرتبة').setDefaultMemberPermissions(ADMIN)
    .addBooleanOption(o=>o.setName('enabled').setDescription('تشغيل أو إيقاف الترحيب'))
    .addChannelOption(o=>o.setName('channel').setDescription('قناة رسائل الترحيب').addChannelTypes(...TEXT_CHANNEL_TYPES))
    .addChannelOption(o=>o.setName('log_channel').setDescription('قناة سجل الترحيب').addChannelTypes(...TEXT_CHANNEL_TYPES))
    .addChannelOption(o=>o.setName('rules_channel').setDescription('قناة القوانين').addChannelTypes(...TEXT_CHANNEL_TYPES))
    .addRoleOption(o=>o.setName('auto_role').setDescription('رتبة تمنح تلقائيًا للعضو الجديد'))
    .addBooleanOption(o=>o.setName('card').setDescription('إرفاق بطاقة ترحيب مرئية'))
    .addBooleanOption(o=>o.setName('dm').setDescription('إرسال ترحيب خاص للعضو'))
    .addBooleanOption(o=>o.setName('include_bots').setDescription('إرسال الترحيب للبوتات أيضًا')),
  new SlashCommandBuilder().setName('welcome-template').setDescription('تخصيص نص الترحيب العام أو رسالة الترحيب الخاصة').setDefaultMemberPermissions(ADMIN)
    .addStringOption(o=>o.setName('type').setDescription('أين يرسل القالب').setRequired(true).addChoices({name:'رسالة القناة',value:'channel'},{name:'الرسالة الخاصة',value:'dm'}))
    .addStringOption(o=>o.setName('text').setDescription('النص؛ استخدم المتغيرات الموضحة في /welcome-status').setRequired(true).setMaxLength(1000)),
  new SlashCommandBuilder().setName('welcome-design').setDescription('تغيير خلفية بطاقة الترحيب ولونها وعنوانها').setDefaultMemberPermissions(ADMIN)
    .addStringOption(o=>o.setName('theme').setDescription('الخلفية الفنية').addChoices({name:'سديم بنفسجي',value:'nebula'},{name:'واحة عربية',value:'oasis'},{name:'شفق أخضر',value:'aurora'}))
    .addStringOption(o=>o.setName('color').setDescription('لون الإطار HEX مثل #7c5ce7').setMaxLength(7))
    .addStringOption(o=>o.setName('title').setDescription('عنوان الصورة؛ {username} و{server} و{count}').setMaxLength(100)),
  new SlashCommandBuilder().setName('welcome-phrases').setDescription('إضافة أو عرض أو حذف صيغ الترحيب البديلة').setDefaultMemberPermissions(ADMIN)
    .addStringOption(o=>o.setName('action').setDescription('الإجراء').setRequired(true).addChoices({name:'إضافة نص بديل',value:'add'},{name:'عرض النصوص',value:'list'},{name:'حذف كل النصوص البديلة',value:'clear'}))
    .addStringOption(o=>o.setName('text').setDescription('النص البديل (مطلوب عند الإضافة)').setMaxLength(500)),
  new SlashCommandBuilder().setName('welcome-clear').setDescription('مسح قناة أو رتبة من إعدادات الترحيب').setDefaultMemberPermissions(ADMIN)
    .addStringOption(o=>o.setName('setting').setDescription('الإعداد الذي تريد مسحه').setRequired(true).addChoices({name:'قناة الترحيب',value:'channel_id'},{name:'قناة السجل',value:'log_channel_id'},{name:'قناة القوانين',value:'rules_channel_id'},{name:'الرتبة التلقائية',value:'auto_role_id'})),
  new SlashCommandBuilder().setName('welcome-status').setDescription('عرض حالة الترحيب وإعداداته الحالية').setDefaultMemberPermissions(ADMIN),
  new SlashCommandBuilder().setName('welcome-stats').setDescription('عرض إحصاءات الترحيب خلال آخر 24 ساعة والإجمالي').setDefaultMemberPermissions(ADMIN),
  new SlashCommandBuilder().setName('welcome-preview').setDescription('معاينة بطاقة الترحيب والقالب برسالة خاصة'),
  new SlashCommandBuilder().setName('welcome-test').setDescription('إرسال رسالة اختبار إلى قناة الترحيب').setDefaultMemberPermissions(ADMIN),
  new SlashCommandBuilder().setName('welcome-reset').setDescription('إيقاف الترحيب وإعادة إعداداته إلى الوضع الافتراضي').setDefaultMemberPermissions(ADMIN)
].map(c=>c.toJSON());

function mentionRules(id) { return id ? `<#${id}>` : 'غير محددة'; }
function renderValues(member,settings,count) {
  const user=member.user,created=Number(user.createdTimestamp)||Date.now();
  const ageDays=Math.max(0,Math.floor((Date.now()-created)/86400000));
  return {user:`<@${user.id}>`,username:member.displayName||user.username,server:member.guild.name,count,id:user.id,
    created_at:`<t:${Math.floor(created/1000)}:F>`,account_age:`${ageDays} يوم`,rules:mentionRules(settings.rules_channel_id)};
}
function validateTextChannel(channel) { return !!channel && channel.guild && TEXT_CHANNEL_TYPES.includes(channel.type) && channel.isTextBased(); }
function channelFor(guild,id) { return id ? (guild.channels.cache.get(id)||null) : null; }
function roleFor(guild,id) { return id ? (guild.roles.cache.get(id)||null) : null; }
function resultLine(name,result) { return `${name}: ${String(result||'غير متاح').slice(0,300)}`; }

function createWelcomeService({database,client}) {
  async function sendLog(guild,settings,details) {
    const log=channelFor(guild,settings.log_channel_id); if(!validateTextChannel(log))return;
    const embed=new EmbedBuilder().setColor('#7c5ce7').setTitle('سجل الترحيب').setDescription(String(details).slice(0,3500)).setTimestamp();
    await log.send({embeds:[embed],allowedMentions:{parse:[]}}).catch(error=>console.warn('welcome log failed',error.code||error.message));
  }
  async function makePayload(member,settings,{preview=false}={}) {
    const count=Number(member.guild.memberCount)||0,values=renderValues(member,settings,count);
    const template=welcome.pickTemplate(database,member.guild.id,settings);
    const content=welcome.formatTemplate(template,values);
    const payload={content,allowedMentions:{parse:[],users:[member.id],roles:[],repliedUser:false}};
    if(settings.card_enabled){
      const embed=new EmbedBuilder().setColor(settings.card_color||'#7c5ce7').setDescription('🎉 انضم عضو جديد إلى السيرفر.').setTimestamp();
      const defaultTitle=member.guild.id===SUPPORT_GUILD_ID?'مرحبًا بك في الدعم الفني':'{username} نوّر السيرفر';
      const configuredTitle=settings.card_title&&settings.card_title!=='{username} نوّر السيرفر'?settings.card_title:defaultTitle;
      const title=welcome.formatTemplate(configuredTitle,values);
      const image=await renderWelcomeCard({member,guild:member.guild,count,rulesChannelId:settings.rules_channel_id,theme:settings.card_theme,color:settings.card_color,title});
      const attachment=new AttachmentBuilder(image,{name:'welcome-card.png'});
      embed.setImage('attachment://welcome-card.png');payload.embeds=[embed];payload.files=[attachment];
    }
    return {payload,values,content,preview};
  }
  async function assignRole(member,settings) {
    if(!settings.auto_role_id)return 'غير مهيأة';
    const role=roleFor(member.guild,settings.auto_role_id),me=member.guild.members.me;
    if(!role)return 'فشلت: الرتبة المحفوظة لم تعد موجودة';
    if(role.managed||role.id===member.guild.id)return 'فشلت: الرتبة غير قابلة للتعيين';
    if(!me?.permissions.has(PermissionFlagsBits.ManageRoles))return 'فشلت: البوت يحتاج Manage Roles';
    if(role.position>=me.roles.highest.position)return 'فشلت: رتبة البوت يجب أن تكون أعلى';
    try { await member.roles.add(role,'Welcome auto-role');return 'تم منحها'; }
    catch(error){return `فشلت: ${String(error.code||error.message).slice(0,180)}`;}
  }
  async function handleMemberJoin(member) {
    try {
      const settings=welcome.getSettings(database,member.guild.id);
      if(!settings?.enabled || (member.user.bot&&!settings.include_bots))return;
      const channel=channelFor(member.guild,settings.channel_id),joinedAt=member.joinedTimestamp||Date.now();
      if(!welcome.claimEvent(database,member.guild.id,member.id,joinedAt,channel?.id))return;
      const roleResult=await assignRole(member,settings);
      let dmResult='متوقف';
      if(settings.dm_enabled){
        const values=renderValues(member,settings,Number(member.guild.memberCount)||0);
        const dm=welcome.formatTemplate(settings.dm_template,values);
        try{await member.send({content:dm,allowedMentions:{parse:[]}});dmResult='تم الإرسال';}
        catch(error){dmResult=`تعذر الإرسال: ${String(error.code||error.message).slice(0,120)}`;}
      } else dmResult='متوقف';
      let messageResult='لم تُرسل: قناة غير صالحة أو غير متاحة';
      if(validateTextChannel(channel)){
        try{const {payload}=await makePayload(member,settings);await channel.send(payload);messageResult='تم الإرسال';}
        catch(error){
          messageResult=`فشل الإرسال: ${String(error.code||error.message).slice(0,150)}`;
          // A renderer or attachment failure must not suppress the plain welcome message.
          try{
            const values=renderValues(member,settings,Number(member.guild.memberCount)||0);
            const text=welcome.formatTemplate(welcome.pickTemplate(database,member.guild.id,settings),values);
            await channel.send({content:text,allowedMentions:{parse:[],users:[member.id],roles:[],repliedUser:false}});messageResult='أُرسلت الرسالة النصية بعد تعذر البطاقة';
          }catch(sendError){messageResult=`فشل النص أيضًا: ${String(sendError.code||sendError.message).slice(0,120)}`;}
        }
      }
      welcome.updateEventResults(database,member.guild.id,member.id,joinedAt,{channel_id:channel?.id||null,role_result:roleResult,dm_result:dmResult,message_result:messageResult});
      await sendLog(member.guild,settings,[`العضو: ${member.user.tag||member.id}`,resultLine('الرسالة',messageResult),resultLine('الرتبة التلقائية',roleResult),resultLine('الرسالة الخاصة',dmResult)].join('\n'));
    } catch(error){console.error('welcome join handler failed',error.code||error.message);}
  }
  async function handleCommand(i) {
    if(!i.commandName.startsWith('welcome-'))return false;
    const guildId=i.guild.id;
    if(i.commandName==='welcome-config'){
      const before=welcome.ensureSettings(database,guildId),values={};
      const enabled=i.options.getBoolean('enabled');if(enabled!==null)values.enabled=enabled;
      const channel=i.options.getChannel('channel'),log=i.options.getChannel('log_channel'),rules=i.options.getChannel('rules_channel'),role=i.options.getRole('auto_role');
      for(const [item,label] of [[channel,'قناة الترحيب'],[log,'قناة السجل'],[rules,'قناة القوانين']])if(item&&!validateTextChannel(item))return i.reply({content:`❌ ${label} يجب أن تكون قناة نصية أو إعلانات.`,ephemeral:true});
      if(channel)values.channel_id=channel.id;if(log)values.log_channel_id=log.id;if(rules)values.rules_channel_id=rules.id;
      if(role){const me=i.guild.members.me;if(role.managed||role.id===i.guild.id||!me?.permissions.has(PermissionFlagsBits.ManageRoles)||role.position>=me.roles.highest.position)return i.reply({content:'❌ لا يمكن تعيين هذه الرتبة. امنح البوت Manage Roles واجعل رتبته أعلى منها.',ephemeral:true});values.auto_role_id=role.id;}
      for(const [option,key] of [['card','card_enabled'],['dm','dm_enabled'],['include_bots','include_bots']]){const value=i.options.getBoolean(option);if(value!==null)values[key]=value;}
      const effective={...before,...values};if(effective.enabled&&!effective.channel_id)return i.reply({content:'❌ حدد قناة الترحيب أولًا باستخدام channel.',ephemeral:true});
      const target=channelFor(i.guild,effective.channel_id),me=i.guild.members.me;
      if(effective.enabled&&target&&(!me?.permissionsIn(target).has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.EmbedLinks])||(effective.card_enabled&&!me.permissionsIn(target).has(PermissionFlagsBits.AttachFiles))))return i.reply({content:'❌ البوت يحتاج View Channel وSend Messages وEmbed Links، وAttach Files عند تفعيل البطاقة.',ephemeral:true});
      const saved=welcome.updateSettings(database,guildId,values);
      return i.reply({content:`✅ تم حفظ إعدادات الترحيب. الحالة: **${saved.enabled?'مفعّل':'متوقف'}**. القناة: ${saved.channel_id?`<#${saved.channel_id}>`:'غير محددة'}، البطاقة: **${saved.card_enabled?'مفعلة':'متوقفة'}**، الخاص: **${saved.dm_enabled?'مفعل':'متوقف'}**.`,ephemeral:true,allowedMentions:{parse:[]}});
    }
    if(i.commandName==='welcome-template'){
      const type=i.options.getString('type'),text=i.options.getString('text'),field=type==='dm'?'dm_template':'message_template';
      try{welcome.setTemplate(database,guildId,field,text);return i.reply({content:'✅ تم حفظ القالب. المتغيرات المتاحة: `{user}` و`{username}` و`{server}` و`{count}` و`{id}` و`{created_at}` و`{account_age}` و`{rules}`.',ephemeral:true,allowedMentions:{parse:[]}});}catch(error){return i.reply({content:`❌ ${error.message}`,ephemeral:true});}
    }
    if(i.commandName==='welcome-design'){
      const values={};const theme=i.options.getString('theme'),color=i.options.getString('color'),title=i.options.getString('title');
      if(theme)values.card_theme=theme;if(color)values.card_color=color;if(title)values.card_title=title;
      if(!Object.keys(values).length)return i.reply({content:'اختر إعدادًا واحدًا على الأقل: theme أو color أو title.',ephemeral:true});
      try{const saved=welcome.updateSettings(database,guildId,values);return i.reply({content:`✅ تم تحديث بطاقة الترحيب. الخلفية: **${saved.card_theme}** · اللون: **${saved.card_color}** · العنوان: ${saved.card_title}\nاستخدم /welcome-preview لمعاينة التصميم.`,ephemeral:true,allowedMentions:{parse:[]}});}catch(error){return i.reply({content:`❌ ${error.message}`,ephemeral:true});}
    }
    if(i.commandName==='welcome-phrases'){
      const action=i.options.getString('action');
      try{
        if(action==='add'){const text=i.options.getString('text');if(!text)return i.reply({content:'❌ أدخل text عند اختيار الإضافة.',ephemeral:true});const rows=welcome.addPhrase(database,guildId,text);return i.reply({content:`✅ أضيف النص البديل. أصبح لديك ${rows.length} من 10.`,ephemeral:true,allowedMentions:{parse:[]}});}
        if(action==='clear'){const removed=welcome.clearPhrases(database,guildId);return i.reply({content:`✅ حُذفت ${removed} نصوص بديلة.`,ephemeral:true});}
        const rows=welcome.listPhrases(database,guildId);return i.reply({content:rows.length?rows.map((row,index)=>`${index+1}. ${row.phrase.slice(0,150)}`).join('\n').slice(0,1900):'لا توجد نصوص بديلة.',ephemeral:true,allowedMentions:{parse:[]}});
      }catch(error){return i.reply({content:`❌ ${error.message}`,ephemeral:true});}
    }
    if(i.commandName==='welcome-clear'){
      const field=i.options.getString('setting');welcome.updateSettings(database,guildId,{[field]:null});return i.reply({content:'✅ مُسح الإعداد المحدد.',ephemeral:true});
    }
    if(i.commandName==='welcome-reset'){
      welcome.resetSettings(database,guildId);return i.reply({content:'✅ أُوقف الترحيب ومُسحت إعداداته ونصوصه البديلة. لم تُمس بيانات التكتات أو الرتب.',ephemeral:true});
    }
    if(i.commandName==='welcome-status'){
      const s=welcome.ensureSettings(database,guildId),phrases=welcome.listPhrases(database,guildId);
      const embed=new EmbedBuilder().setColor('#7c5ce7').setTitle('إعدادات الترحيب').addFields(
        {name:'الحالة',value:s.enabled?'مفعّل':'متوقف',inline:true},{name:'بطاقة الصورة',value:s.card_enabled?'مفعلة':'متوقفة',inline:true},{name:'رسالة خاصة',value:s.dm_enabled?'مفعلة':'متوقفة',inline:true},
        {name:'القناة',value:s.channel_id?`<#${s.channel_id}>`:'غير محددة',inline:true},{name:'قناة السجل',value:s.log_channel_id?`<#${s.log_channel_id}>`:'غير محددة',inline:true},{name:'قناة القوانين',value:s.rules_channel_id?`<#${s.rules_channel_id}>`:'غير محددة',inline:true},
        {name:'الرتبة التلقائية',value:s.auto_role_id?`<@&${s.auto_role_id}>`:'غير محددة',inline:true},{name:'البوتات',value:s.include_bots?'يشملها':'مستثناة',inline:true},{name:'النصوص البديلة',value:String(phrases.length),inline:true},
        {name:'تصميم البطاقة',value:`الخلفية: ${s.card_theme}\nاللون: ${s.card_color}\nالعنوان: ${s.card_title}`},
        {name:'قالب القناة',value:String(s.message_template).slice(0,1000)},{name:'قالب الرسالة الخاصة',value:String(s.dm_template).slice(0,1000)}
      ).setFooter({text:'المتغيرات: {user} {username} {server} {count} {id} {created_at} {account_age} {rules}'});
      return i.reply({embeds:[embed],ephemeral:true,allowedMentions:{parse:[]}});
    }
    if(i.commandName==='welcome-stats'){
      const values=welcome.stats(database,guildId);return i.reply({content:`📊 إجمالي أحداث الترحيب: **${values.total}**\nخلال آخر 24 ساعة: **${values.last24h}**`,ephemeral:true});
    }
    if(i.commandName==='welcome-preview'){
      const s=welcome.ensureSettings(database,guildId),member=i.member;
      try{const {payload}=await makePayload(member,s,{preview:true});return i.reply({content:'معاينة البطاقة والقالب باستخدام حسابك. الرسالة خاصة بك فقط.',files:payload.files||[],embeds:payload.embeds||[],allowedMentions:{parse:[]},ephemeral:true});}
      catch(error){console.error('welcome preview failed',error.code||error.message);return i.reply({content:'❌ تعذرت معاينة البطاقة على هذا الخادم.',ephemeral:true});}
    }
    if(i.commandName==='welcome-test'){
      const s=welcome.ensureSettings(database,guildId),channel=channelFor(i.guild,s.channel_id);
      if(!s.channel_id||!validateTextChannel(channel))return i.reply({content:'❌ حدد قناة ترحيب نصية صالحة أولًا.',ephemeral:true});
      await i.deferReply({ephemeral:true});
      try{const {payload}=await makePayload(i.member,s);await channel.send(payload);return i.editReply(`✅ أُرسلت رسالة اختبار في ${channel}. تستخدم بياناتك أنت ولا تسجل كعضو منضم.`);}
      catch(error){return i.editReply(`❌ تعذر إرسال الاختبار: ${String(error.code||error.message).slice(0,200)}`);}
    }
    return false;
  }
  return {commands,handleCommand,handleMemberJoin};
}

module.exports={commands,createWelcomeService,renderValues,validateTextChannel};
