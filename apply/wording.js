// Every sentence of the application forms, except the interview questions (those are private, in the question bank).
// The directors change these on /edit; what they write is kept in the database (edit/texts.js) and wins over this list.
// plain: one line without bold or links. keep: cannot be left empty. {…} is filled in for each candidate.
const { ROLES, TOPICS, SHARED } = require('./roles');
const texts = require('../edit/texts');
const { esc, textOf } = require('../edit/html');

const MAIL = '<a href="mailto:info@madrasterrace.com">info@madrasterrace.com</a>', LIST = [];
const add = (key, orig, o = {}) => LIST.push({ key, orig, ...o, tokens: orig.match(/\{[^}]+\}/g) || [] });
const line = (key, orig, o) => add(key, esc(orig), { plain: true, keep: true, ...o });
const PRIVACY = 'This tells candidates what the form really does with their information. Change the wording, but keep the facts. If the facts should change, ask Claude, because the form itself has to change too.';

add('intro.lead', 'We read every application. This is your chance to show us how you think.');
add('intro.time', 'It takes about 30 to 45 minutes. Your answers save as you type, so you can stop and come back.');
add('intro.questions', 'You get five questions chosen for you, and one hand sketch to draw on paper.', { keep: true });
add('intro.questionsMore', 'You get five questions chosen for you, {number of questions} that we ask everyone, and one hand sketch to draw on paper.', { keep: true });
add('intro.portfolio', 'Keep your portfolio ready. You can upload it with the form or email it to us.');
add('intro.ownwords', 'Answer in your own words. You may use AI only to correct grammar or to translate, and we ask you to tell us if you did.');
line('intro.infoTitle', 'Your information');
add('intro.info', 'We collect what you enter here, your Google name and email address, and how each answer was entered (time taken and pasted text). Only the directors of Madras Terrace can see it. Claude, an AI service from Anthropic, helps us review the answers and the sketch; we do not send it your contact details or portfolio. A person makes every decision.', { keep: true, warn: PRIVACY });
add('intro.delete', `If you are not selected, we delete your application after 12 months. To have it deleted earlier, write to ${MAIL}.`, { keep: true, warn: PRIVACY });
add('intro.ai', 'We use AI to help us filter your answers, but the Principal Architect makes every decision. We keep applications for up to 12 months.', { keep: true, warn: PRIVACY });
line('intro.signin', 'Sign in with Google to apply');
add('intro.signinWhy', 'We ask you to sign in so that we know who is applying. We do not get access to your Google account.');
add('intro.agree', 'I agree to Madras Terrace using this information to consider my application.', { keep: true, warn: PRIVACY });
line('intro.start', 'Start');
line('btn.next', 'Next'); line('btn.back', 'Back');
line('about.title', 'About you');
line('portfolio.title', 'Your portfolio');
add('portfolio.note', 'Include hand drawings and photos of your own work if you have them.');
line('portfolio.how', 'How would you like to send it?');
line('portfolio.form', 'Upload it here, or give a link'); line('portfolio.email', 'Email it to you'); line('portfolio.none', 'I do not have one');
line('portfolio.pdf', 'PDF, up to 15 MB');
line('field.plink.label', 'Or a link'); add('field.plink.help', 'Start it with https:// and check that anyone with the link can open it.');
add('portfolio.emailNote', 'Email it to {our email} and write your reference number, {reference number}, in the subject. We will remind you after you submit.', { keep: true });
line('field.pnote.label', 'Pick one drawing or project in it. What would you change now?');
add('question.help', 'About 80 to 150 words, in your own words. Simple English is fine.');
line('situations.title', 'What would you do at site?'); add('situations.lead', 'Choose one for each, or write your own answer.'); line('situations.other', 'Something else:');
line('sketch.title', 'Hand sketch');
add('sketch.how', 'Draw it by hand on paper. Write your reference number, {reference number}, on the sheet, then take a clear photo. It need not be neat. We want to see how you think.', { keep: true });
line('sketch.photo', 'Photo of your sketch');
line('finish.title', 'Before you submit');
line('finish.ai', 'Did you use AI, such as ChatGPT, for your answers?');
add('finish.aiHelp', 'Using it for grammar or translation is fine. Please be honest: it will not go against you.');
line('finish.none', 'No'); line('finish.language', 'Yes, only for grammar or translation'); line('finish.more', 'Yes, for more than that');
line('field.ainote.label', 'If yes, what did you use it for?');
add('finish.final', 'You cannot change your answers after submitting.');
line('finish.submit', 'Submit application');
line('alert.title', 'One thing before you submit');
add('alert.body', 'Some of your answers read as if they were written with AI: {the questions}. We may be wrong.', { keep: true });
add('alert.ask', 'We would much rather hear your own thoughts, even in simple English or with mistakes. Would you like to rewrite them, or submit as they are?', { keep: true });
line('alert.keep', 'Submit as they are'); line('alert.rewrite', 'Rewrite my answers');
line('done.title', 'Thank you for applying');
add('done.received', 'We have received your application. Your reference number is {reference number}.', { keep: true });
add('done.email', '<strong>Please email your portfolio now</strong> to {our email}, with {reference number} in the subject.', { keep: true });
add('done.next', 'We will get back to you within 1 week if you are selected for the next round.');
add('done.back', 'To see where your application stands, open this page again and sign in with the same Google account.');
line('status.received.title', 'We have your application');
add('status.received.body', 'We are reviewing it. When there is news, you will see it on this page. Your reference number is {reference number}.', { keep: true });
line('status.shortlist.title', 'You are on our shortlist');
add('status.shortlist.body', 'We liked your application and would like to talk to you. We will contact you soon. Your reference number is {reference number}.', { keep: true });
line('status.decline.title', 'Thank you for applying to Madras Terrace');
add('status.decline.body', 'We are not taking your application forward this time. We have only a few places, and this is not a judgement of your ability. Thank you for the time and thought you gave it.', { keep: true });
add('status.decline.tips', 'Here are some tips that help any application. We share the same ones with everyone.');
add('status.decline.tip1', 'Answer from your own experience. One real example says more than a page of general ideas.');
add('status.decline.tip2', 'Show how you think. Hand sketches, site photos and mistakes you corrected are as useful as finished renders.');
add('status.decline.tip3', 'Keep your portfolio short. Choose a few projects and say what you did yourself in each.');
add('status.decline.tip4', 'Visit buildings and construction sites whenever you can, and write down what you notice.');
add('status.decline.again', 'You are welcome to apply again after a year, or for a different role at any time.');
for (const t of Object.keys(TOPICS)) if (!SHARED.includes(t)) line('topic.' + t, TOPICS[t]);
const seen = new Set();
for (const [role, R] of Object.entries(ROLES)) {
  line(role + '.title', R.title);
  for (const f of R.fields) {
    if (!seen.has(f.key)) line(`field.${f.key}.label`, f.label);
    if (f.help && !seen.has(f.key + '?')) { add(`field.${f.key}.help`, esc(f.help)); seen.add(f.key + '?'); }
    seen.add(f.key);
  }
  (R.situations || []).forEach(([s, opts], i) => { line(`${role}.s${i}`, s); opts.forEach((o, j) => line(`${role}.s${i}.${j}`, o)); });
}

// key -> wording for one environment
const now = env => { const t = texts.get(env, 'form'); return Object.fromEntries(LIST.map(x => [x.key, t.has(x.key) ? t.get(x.key) : x.orig])); };
// Messages only some candidates may read, such as the one with a phone number for those on the shortlist. They are sent
// only to the candidate they are for, and are never listed in public.
const secret = key => /^(status|alert)\./.test(key);
const only = (env, start) => Object.fromEntries(Object.entries(now(env)).filter(([k]) => k.startsWith(start)));
// What one visitor's page gets. app: their own application, if they have one
const visible = (env, app) => ({ ...Object.fromEntries(Object.entries(now(env)).filter(([k]) => !secret(k))), ...(app && app.status === 'submitted' ? only(env, `status.${app.told || 'received'}.`) : {}) });
// A role with its labels, help and situations as they are worded now, in plain text
function role(env, name) {
  const w = now(env), t = k => textOf(w[k] || ''), R = ROLES[name];
  return { ...R, title: t(name + '.title'), fields: R.fields.map(f => ({ ...f, label: t(`field.${f.key}.label`), help: f.help ? t(`field.${f.key}.help`) || undefined : undefined, helps: !!f.help })),
    situations: (R.situations || []).map(([, opts], i) => [t(`${name}.s${i}`), opts.map((_, j) => t(`${name}.s${i}.${j}`))]) };
}
module.exports = { list: () => LIST, now, only, visible, secret, role, roleOf: key => Object.keys(ROLES).find(r => key.startsWith(r + '.')) || (/^topic\.(costing|quantity|sitework|quality)$/.test(key) ? 'site-engineer' : 'internship') };
