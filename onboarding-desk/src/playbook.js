// The starting playbook. Every line can be edited inside the app; this is only the default.
// who:   us (our team), merchant, or partner (acquiring bank, processor)
// days:  business days allowed. For merchant and partner steps the clock starts when they're asked.
// after: steps that must be finished first
// when:  always | online | history | high
// role:  ties a step to a check that needs to know what the step means
// maxAge: calendar days a document (or, for our own steps, a check) stays good, measured at ageAt
export const STAGES = ['Intake', 'Business checks', 'Money and website', 'Decision', 'Go live'];

export const PLAYBOOK = [
  { id: 'application', stage: 0, name: 'Application complete', who: 'merchant', days: 2, after: [], when: 'always',
    proof: 'Link to the signed application',
    sop: 'Send the application form.\nCheck that legal name, trading name, address, website, products, expected monthly volume and average sale are all filled in.\nSend it back once with every gap listed, not one gap at a time.' },
  { id: 'fit', stage: 0, name: 'Allowed business and category code', who: 'us', days: 1, after: ['application'], when: 'always',
    proof: 'Category code (MCC) and why it fits',
    sop: 'Compare what they sell with our restricted and prohibited lists.\nPick the merchant category code from what the website sells, not from what the application says.\nIf it is a restricted type, mark the merchant high risk so the extra steps appear.' },
  { id: 'registration', stage: 1, name: 'Registration document', who: 'merchant', days: 3, after: ['application'], when: 'always', name_on: true,
    proof: 'Link to the articles or registry extract',
    sop: 'Ask for articles of incorporation or a current registry extract.\nLook the company up in the state or national registry and check that it is active.\nType the name exactly as the document shows it.' },
  { id: 'tax', stage: 1, name: 'Tax ID letter', who: 'merchant', days: 3, after: ['application'], when: 'always', name_on: true,
    proof: 'Link to the letter. Never type the number here',
    sop: 'Ask for the IRS letter (CP 575 or 147C) or the local equivalent.\nType the name exactly as the letter shows it.' },
  { id: 'address', stage: 1, name: 'Proof of business address', who: 'merchant', days: 3, after: ['application'], when: 'always', maxAge: 90, ageAt: 'decision',
    proof: 'Link to the lease, utility bill or bank statement',
    sop: 'Accept a lease, a utility bill or a bank statement in the business name.\nA P.O. box or a mail forwarding address is not enough by itself.' },
  { id: 'owners', stage: 1, name: 'Owners and control person listed', who: 'merchant', days: 3, after: ['application'], when: 'always', role: 'owners',
    proof: 'Link to the signed ownership form',
    sop: 'List everyone who owns 25% or more, directly or through another company.\nList one person who controls the business, even if they own nothing.\nIf 25% or more is still unexplained, ask who holds it.' },
  { id: 'ids', stage: 1, name: 'Owner IDs verified', who: 'us', days: 2, after: ['owners'], when: 'always', role: 'ids',
    proof: 'Link to the ID check result',
    sop: 'Check a government photo ID for each owner of 25% or more and for the control person.\nMark each person as checked in the owner list.\nKeep ID images in the approved document store, never in this tracker.' },
  { id: 'sanctions', stage: 1, name: 'Sanctions screening', who: 'us', days: 1, after: ['owners'], when: 'always', maxAge: 30, ageAt: 'live',
    proof: 'Link to the screening result',
    sop: 'Screen the business, its trading names and every listed person.\nWrite down how each possible match was cleared.\nScreen again if go-live is more than 30 days after the last screening.' },
  { id: 'terminated', stage: 1, name: 'Terminated merchant lookup', who: 'partner', days: 2, after: ['owners'], when: 'always',
    proof: 'Reference for the MATCH or VMSS result',
    sop: 'Ask the acquiring bank to check the terminated merchant files (Mastercard MATCH, Visa VMSS).\nA hit is not an automatic no. Record the reason code and send it to risk.' },
  { id: 'bank', stage: 2, name: 'Bank account proof', who: 'merchant', days: 3, after: ['application'], when: 'always', name_on: true, maxAge: 90, ageAt: 'decision',
    proof: 'Link to the bank letter or voided check. Never type the number here',
    sop: 'Ask for a bank letter or a voided check for the account that will receive payouts.\nThe account must be in the name of the business, not a person.\nType the account holder name exactly as shown.' },
  { id: 'statements', stage: 2, name: 'Processing statements, 3 months', who: 'merchant', days: 3, after: ['application'], when: 'history', maxAge: 90, ageAt: 'decision',
    proof: 'Link to the statements, with the dispute rate',
    sop: 'Ask for the last three full months from the current processor.\nWork out the dispute rate and compare volume with the application.\nUse the end date of the newest statement as the document date.' },
  { id: 'website', stage: 2, name: 'Website review', who: 'us', days: 2, after: ['application'], when: 'online',
    proof: 'Link to screenshots, with anything missing',
    sop: 'Check for: what is sold and the price with its currency, refund and cancellation policy, delivery policy, privacy policy, terms, contact details and business address.\nCheckout must use HTTPS.\nThe name on the site must match the application or a registered trading name.\nSend the merchant one list with everything to fix.' },
  { id: 'license', stage: 2, name: 'License for a regulated product', who: 'merchant', days: 5, after: ['fit'], when: 'high', expires: true,
    proof: 'Link to the license and where it was looked up',
    sop: 'Ask for the license that covers what they sell and where they sell it.\nLook the number up with the regulator.\nIf no license applies, mark this step as not needed and say why.' },
  { id: 'pci', stage: 2, name: 'PCI self-assessment', who: 'merchant', days: 5, after: ['application'], when: 'always', maxAge: 365, ageAt: 'live',
    proof: 'Link to the signed questionnaire or certificate',
    sop: 'Tell the merchant which questionnaire fits how they take cards.\nCheck that it is signed and dated within the last year.' },
  { id: 'decision', stage: 3, name: 'Risk review and decision', who: 'us', days: 2, when: 'always', role: 'decision',
    after: ['fit', 'registration', 'tax', 'address', 'ids', 'sanctions', 'terminated', 'bank', 'statements', 'website', 'license', 'pci'],
    proof: 'Decision, limits, reserve and the reason',
    sop: 'Open the Checks page for this merchant and clear what it lists.\nWrite the decision, volume limit, reserve and reason in two or three sentences.\nIf the answer is no, close the case as declined and say why.' },
  { id: 'second', stage: 3, name: 'Second approval', who: 'us', days: 1, after: ['decision'], when: 'high', role: 'second',
    proof: 'What the second person checked',
    sop: 'Someone other than the first reviewer reads the case and agrees or sends it back.' },
  { id: 'agreement', stage: 3, name: 'Agreement signed', who: 'merchant', days: 3, after: ['decision', 'second'], when: 'always',
    proof: 'Link to the signed agreement',
    sop: 'Send the agreement with fees, reserve and payout timing filled in.\nThe signer should be the control person or have written authority.' },
  { id: 'setup', stage: 4, name: 'Account set up', who: 'us', days: 1, after: ['agreement'], when: 'always',
    proof: 'Account reference',
    sop: 'Create the account with the approved limits, category code, statement descriptor and payout account.\nHave the limits read back against the decision note.' },
  { id: 'test', stage: 4, name: 'Test payment and payout', who: 'merchant', days: 2, after: ['setup'], when: 'always',
    proof: 'References for the payment, refund and payout',
    sop: 'Ask the merchant to run one small payment and one refund.\nCheck the statement descriptor.\nConfirm that a payout arrived in the right account.' },
  { id: 'live', stage: 4, name: 'Live', who: 'us', days: 1, after: ['test'], when: 'always', role: 'live',
    proof: 'Who told the merchant, and when to check in',
    sop: 'Turn on live payments.\nTell the merchant who to contact and when the first payout lands.\nBook a check-in for the end of their first week.' },
];

const WHO = ['us', 'merchant', 'partner'], WHEN = ['always', 'online', 'history', 'high'];
/** Makes an edited or imported playbook safe to run: known values, unique ids, and no step waiting on a later one. */
export function cleanPlaybook(steps) {
  const seen = new Set();
  const out = [];
  for (const s of Array.isArray(steps) ? steps : []) {
    if (!s || typeof s.id !== 'string' || !/^[\w-]{1,40}$/.test(s.id) || seen.has(s.id) || s.id in {}) continue;
    const keep = {
      id: s.id, stage: Math.min(4, Math.max(0, Math.trunc(+s.stage) || 0)), name: String(s.name || 'Untitled step').slice(0, 80),
      who: WHO.includes(s.who) ? s.who : 'us', days: Math.min(60, Math.max(1, Math.round(+s.days) || 1)),
      after: (Array.isArray(s.after) ? s.after : []).filter(a => seen.has(a)), when: WHEN.includes(s.when) ? s.when : 'always',
      proof: String(s.proof || ''), sop: String(s.sop || ''),
    };
    if (['owners', 'ids', 'decision', 'second', 'live'].includes(s.role) && !out.some(x => x.role === s.role)) keep.role = s.role;
    if (s.name_on) keep.name_on = true;
    if (s.expires) keep.expires = true;
    if (+s.maxAge > 0) { keep.maxAge = Math.round(+s.maxAge); keep.ageAt = s.ageAt === 'live' ? 'live' : 'decision'; }
    seen.add(s.id); out.push(keep);
  }
  return out;
}

export function playbookMarkdown(steps, title = 'Merchant onboarding playbook') {
  const who = { us: 'our team', merchant: 'the merchant', partner: 'our partner' };
  const when = { always: '', online: ' Only if they sell online.', history: ' Only if they have processed cards before.', high: ' Only if they are high risk.' };
  return `# ${title}\n` + STAGES.map((st, i) => {
    const list = steps.filter(s => s.stage === i);
    return list.length ? `\n## ${st}\n` + list.map(s => `\n### ${s.name}\n\nDone by ${who[s.who]} within ${s.days} business day${s.days > 1 ? 's' : ''}.${when[s.when]}\n\n${s.sop.split('\n').filter(Boolean).map(l => `- [ ] ${l}`).join('\n')}\n\nProof to keep: ${s.proof || 'none'}\n`).join('') : '';
  }).join('');
}
