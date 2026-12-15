'use strict';

const path=require('node:path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const FONT_DIR=path.join(__dirname,'..','assets','fonts');
for(const file of ['NotoSansArabic-Regular.ttf','NotoSansArabic-Bold.ttf'])GlobalFonts.registerFromPath(path.join(FONT_DIR,file),'WelcomeArabic');
for(const file of ['Amiri-Regular.ttf','Amiri-Bold.ttf'])GlobalFonts.registerFromPath(path.join(FONT_DIR,file),'WelcomeMixed');

const WIDTH=1200, HEIGHT=675;
const CDN_HOSTS=new Set(['cdn.discordapp.com','media.discordapp.net']);

function safeImageURL(value) {
  try {
    const url=new URL(value);
    if(url.protocol!=='https:'||!CDN_HOSTS.has(url.hostname)) return null;
    return url.toString();
  } catch { return null; }
}
async function loadRemoteImage(value) {
  const url=safeImageURL(value); if(!url)return null;
  try {
    const response=await fetch(url,{signal:AbortSignal.timeout(4500)});
    if(!response.ok)return null;
    const length=Number(response.headers.get('content-length')||0);
    if(length>4*1024*1024)return null;
    const data=Buffer.from(await response.arrayBuffer());
    if(data.length>4*1024*1024)return null;
    return await loadImage(data);
  } catch { return null; }
}
function roundedRect(ctx,x,y,w,h,r) {
  const radius=Math.min(r,w/2,h/2);
  ctx.beginPath();ctx.moveTo(x+radius,y);ctx.arcTo(x+w,y,x+w,y+h,radius);ctx.arcTo(x+w,y+h,x,y+h,radius);ctx.arcTo(x,y+h,x,y,radius);ctx.arcTo(x,y,x+w,y,radius);ctx.closePath();
}
function fontFamilyFor(text) {
  const hasArabic=/[\u0600-\u06ff]/.test(text);
  const hasLatin=/[A-Za-z]/.test(text);
  return hasArabic&&!hasLatin?'WelcomeArabic':'WelcomeMixed';
}
function fitText(ctx,text,maxWidth,font,weight='700') {
  const family=fontFamilyFor(text);let size=font;ctx.font=`${weight} ${size}px ${family}, sans-serif`;
  while(ctx.measureText(text).width>maxWidth&&size>22){size-=2;ctx.font=`${weight} ${size}px ${family}, sans-serif`;}
  return size;
}
function safeText(value,max=60) { return String(value||'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,max); }

async function renderWelcomeCard({member,guild,count,rulesChannelId=null}) {
  const canvas=createCanvas(WIDTH,HEIGHT),ctx=canvas.getContext('2d');
  const base=ctx.createLinearGradient(0,0,WIDTH,HEIGHT);base.addColorStop(0,'#171329');base.addColorStop(.48,'#32204c');base.addColorStop(1,'#713a69');ctx.fillStyle=base;ctx.fillRect(0,0,WIDTH,HEIGHT);
  const glow=ctx.createRadialGradient(930,80,15,930,80,560);glow.addColorStop(0,'rgba(255,191,133,.43)');glow.addColorStop(1,'rgba(255,191,133,0)');ctx.fillStyle=glow;ctx.fillRect(0,0,WIDTH,HEIGHT);
  // A restrained pixel-landscape motif echoes the reference without copying its screenshot.
  ctx.globalAlpha=.28;ctx.fillStyle='#171a37';
  const blocks=[[0,470,220,205],[165,405,190,270],[330,485,210,190],[520,420,170,255],[700,470,210,205],[900,390,210,285],[1080,455,160,220]];
  for(const [x,y,w,h] of blocks)ctx.fillRect(x,y,w,h);
  ctx.fillStyle='#314665';for(const [x,y,w] of [[70,430,80],[246,372,75],[390,450,85],[565,390,75],[770,438,90],[970,355,92]])ctx.fillRect(x,y,w,32);
  ctx.globalAlpha=1;
  // Subtle frame and decorative accents.
  roundedRect(ctx,22,22,WIDTH-44,HEIGHT-44,34);ctx.strokeStyle='rgba(255,255,255,.18)';ctx.lineWidth=2;ctx.stroke();
  ctx.fillStyle='rgba(255,255,255,.08)';roundedRect(ctx,90,82,WIDTH-180,HEIGHT-164,32);ctx.fill();
  const guildName=safeText(guild?.name,50),display=safeText(member?.displayName||member?.user?.username,36),tag=safeText(member?.user?.username,36);
  const [avatar,guildIcon]=await Promise.all([
    loadRemoteImage(member?.displayAvatarURL?.({extension:'png',size:512})),
    loadRemoteImage(guild?.iconURL?.({extension:'png',size:128}))
  ]);
  const iconX=WIDTH/2,iconY=240,avatarRadius=91;
  ctx.save();ctx.shadowColor='rgba(10,5,20,.55)';ctx.shadowBlur=28;ctx.shadowOffsetY=10;
  ctx.beginPath();ctx.arc(iconX,iconY,avatarRadius+10,0,Math.PI*2);ctx.fillStyle='rgba(255,255,255,.92)';ctx.fill();ctx.restore();
  ctx.save();ctx.beginPath();ctx.arc(iconX,iconY,avatarRadius,0,Math.PI*2);ctx.clip();
  if(avatar)ctx.drawImage(avatar,iconX-avatarRadius,iconY-avatarRadius,avatarRadius*2,avatarRadius*2);
  else {ctx.fillStyle='#9866d8';ctx.fillRect(iconX-avatarRadius,iconY-avatarRadius,avatarRadius*2,avatarRadius*2);ctx.fillStyle='#fff';const initial=(display||'؟').slice(0,1);ctx.font=`bold 76px ${fontFamilyFor(initial)}, Arial`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(initial,iconX,iconY);}
  ctx.restore();
  if(guildIcon){ctx.save();ctx.beginPath();ctx.arc(102,116,33,0,Math.PI*2);ctx.clip();ctx.drawImage(guildIcon,69,83,66,66);ctx.restore();}
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle='rgba(255,255,255,.76)';ctx.font='600 21px WelcomeArabic, Arial, sans-serif';ctx.fillText('أهلاً بك في',WIDTH/2,378);
  ctx.fillStyle='#fff9e9';const title=`${display} نوّر السيرفر`;fitText(ctx,title,930,57);ctx.fillText(title,WIDTH/2,438);
  ctx.fillStyle='rgba(255,255,255,.78)';ctx.font='500 24px WelcomeArabic, Arial, sans-serif';fitText(ctx,guildName,780,24,'500');ctx.fillText(guildName,WIDTH/2,483);
  const badgeText=`العضو رقم ${Number(count)||0}`;ctx.font='700 21px WelcomeArabic, Arial, sans-serif';const badgeWidth=Math.max(220,ctx.measureText(badgeText).width+56);
  roundedRect(ctx,(WIDTH-badgeWidth)/2,520,badgeWidth,54,27);ctx.fillStyle='rgba(255,255,255,.15)';ctx.fill();ctx.strokeStyle='rgba(255,255,255,.25)';ctx.lineWidth=1;ctx.stroke();ctx.fillStyle='#fff';ctx.fillText(badgeText,WIDTH/2,547);
  ctx.textAlign='left';ctx.fillStyle='rgba(255,255,255,.72)';ctx.font='500 17px WelcomeMixed, Arial, sans-serif';ctx.fillText(tag,92,592);
  const joined=member?.joinedAt?new Date(member.joinedAt).toLocaleDateString('ar',{year:'numeric',month:'short',day:'numeric'}):'';
  if(joined){ctx.textAlign='right';ctx.fillText(`تاريخ الانضمام ${joined}`,WIDTH-92,592);}
  if(rulesChannelId){ctx.textAlign='center';ctx.fillStyle='rgba(255,255,255,.67)';ctx.font='500 16px WelcomeArabic, Arial, sans-serif';ctx.fillText('لا تنسَ الاطلاع على القوانين',WIDTH/2,625);}
  return canvas.toBuffer('image/png');
}

module.exports={renderWelcomeCard,safeImageURL,loadRemoteImage,fontFamilyFor};
