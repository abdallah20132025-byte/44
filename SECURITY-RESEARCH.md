# مراجع Discord وحدود الحماية

هذا الملف فهرس لمراجع المنصة وحدود ما يمكن للبوت الاعتماد عليه، وليس شهادة تدقيق أو نتيجة اختبار ضد Discord حي. رُبطت الوظائف في هذا المشروع مع `discord.js v14`، لكن يلزم فحص إعدادات التطبيق وصلاحياته في كل سيرفر.

## مراجع رسمية

- Audit Logs: <https://discord.com/developers/docs/resources/audit-log>
- Gateway Intents: <https://discord.com/developers/docs/topics/gateway>
- Permissions: <https://discord.com/developers/docs/topics/permissions>
- Channels: <https://discord.com/developers/docs/resources/channel>
- Guilds: <https://discord.com/developers/docs/resources/guild>
- Webhooks: <https://discord.com/developers/docs/resources/webhook>
- Rate Limits: <https://discord.com/developers/docs/topics/rate-limits>
- Auto Moderation: <https://discord.com/developers/docs/resources/auto-moderation>

## اعتبارات التنفيذ

- يلزم `View Audit Log` لنسبة الحدث إلى منفذه. قد يتأخر السجل أو لا تتاح بياناته؛ لذلك لا تكفي مطابقة أحدث سجل، ولا تُفرض عقوبة تلقائية عندما لا يوجد سجل حديث يطابق الحدث والهدف والنوع.
- قراءة محتوى الرسائل تعتمد على Message Content Intent، وأحداث الأعضاء الجدد تعتمد على Server Members Intent. يجب تفعيل الـ Intents المناسبة في Developer Portal ومنح الصلاحيات المطلوبة.
- Discord يدير REST rate limits ديناميكيًا. يستخدم البوت `discord.js` ويفصل تدقيق الأحداث لكل سيرفر ويوقف مسار الاستعادة عند 429؛ لا يضمن ذلك أن عملية طويلة ستنتهي أو أن واجهة API لن ترفضها.
- يمنع البوت صلاحية Administrator عن الأدوار التي يجري استعادتها، ويعرض الخطة ويتطلب تأكيد رقم النسخة. لا يستطيع استعادة رسائل قديمة أو أعضاء أو تعيينات رتبهم كنسخة مطابقة.
- لا يستطيع البوت تقييد مالك السيرفر أو منع لقطات الشاشة/النسخ اليدوي. كما لا يقرأ البريد أو الهاتف لإسناد درجة خطورة؛ هذه البيانات ليست متاحة له بهذه الصورة.
- راجع `AUDIT-REPORT.md` للتفريق بين الخصائص المنفذة جزئيًا وغير المنفذة.
