// What each application form asks. The question bank and its scoring guides are private and live in the database,
// never in this (public) repository.
const text = (key, label, o = {}) => ({ key, label, type: 'text', required: true, ...o });
const NAME = text('name', 'Full name', { autocomplete: 'name' });
const MOBILE = text('mobile', 'Mobile number', { type: 'tel', autocomplete: 'tel' });
const COLLEGE = [text('college', 'College'), text('collegeCity', 'City of the college')];
const WORK = [
  text('city', 'City or town you live in now'),
  text('yearPassed', 'Year you passed out', { type: 'number', min: 1970, max: 2100 }),
  text('skills', 'Special skills'),
  text('interview', 'When can you come to our office in person for an interview?'),
  text('family', 'Family background', { type: 'area', required: false, help: 'Optional. Leave it blank if you prefer.' }),
  text('references', 'References', { type: 'area', required: false, help: 'Optional. Someone who can vouch for your work and commitment.' }),
];

const TOPICS = {
  design: 'Design thinking', climate: 'Climate and sustainability', construction: 'Construction',
  experience: 'Own experience', look: 'Look closely', costing: 'Costing', quantity: 'Quantities',
  sitework: 'Site work', quality: 'Quality and safety', everyone: 'Ask every candidate', sketch: 'Hand sketch',
};
// Topics any role can use: 'everyone' questions are all asked, after the five drawn ones; one 'sketch' is drawn
const SHARED = ['everyone', 'sketch'];

// portfolio: 'required' (with the form or by email, the candidate chooses) | 'optional' (may also say they have none)
const ROLES = {
  internship: {
    title: 'Application for Internship', portfolio: 'required',
    topics: ['design', 'climate', 'construction', 'experience', 'look'],
    fields: [NAME, MOBILE, ...COLLEGE,
      text('semester', 'Semester you are entering'),
      text('start', 'Start date of the internship (approximate)', { type: 'date' }),
      text('days', 'Duration, in actual working days', { type: 'number', min: 1, max: 400,
        help: 'Working days are days in our office. Leave out Sundays, portfolio preparation, exams and trips home. We prefer longer internships, because the practical side of architecture takes time to learn.' }),
      text('stay', 'Where will you stay during the internship?'),
      text('skills', 'Special skills', { help: 'Other than 2D drafting, sketching and 3D modelling' })],
  },
  'junior-architect': {
    title: 'Application for Junior Architect', portfolio: 'required',
    topics: ['design', 'climate', 'construction', 'experience', 'look'],
    fields: [NAME, MOBILE, ...COLLEGE, ...WORK],
  },
  'site-engineer': {
    title: 'Application for Site Engineer', portfolio: 'optional',
    topics: ['costing', 'quantity', 'sitework', 'quality', 'experience'],
    fields: [NAME, MOBILE, ...COLLEGE, ...WORK],
    // The ten situations from the earlier form, same wording and options
    situations: [
      ['Customer asks you to make a change at site. What will you do?', ['If it is small, immediately do it', 'Even if it is small, not do it without asking reporting manager', 'Tell the customer not to make any changes to the design as it is already agreed']],
      ['Customer wants to extend a room but a tree is there. What will you do?', ['Chop the tree and extend the room', 'Retain the tree and change the room', 'Tell customer to talk to architect']],
      ['Customer has a requirement to close a well at the entrance of the site. What will you do?', ['Dump mud and close the well', 'Put a concrete slab and close the well', 'Not close the well, suggest changing the entrance']],
      ['Worker gets hurt at site. What will you do?', ['Advise worker how to take care of himself', "Call worker's boss and tell him to take care", 'Call office and ask to take care of the worker']],
      ['You find that the dimension at site is not matching the design drawing. What will you do?', ['Ask the person who did the design to come to site and measure it first', 'Adjust the design to fit the dimension at site and complete the work', 'Stop the work and inform reporting manager that this mistake is there']],
      ['You need to purchase something unexpected for work to continue, as workers are waiting. What will you do?', ['Ask workers to take leave', 'Purchase from own pocket and later ask reimbursement from office', 'Inform office to purchase and wait for them']],
      ['You go to a new site and the expected workers did not come. What will you do?', ['Inform reporting manager, start work another day', 'Go around to market, get some worker and start something', 'Do some small work by self to start the work and then plan again for next day']],
      ['Customer wants to know the cost of some work. What will you do?', ['Tell if cost is known', 'Not talk about cost to customer', 'Ask the customer to speak to office']],
      ['Customer asks for a shoe rack. What will you do?', ['Call carpenter and do it', 'Calculate the cost and get approval from the customer', 'Ask customer to speak to office']],
      ['Customer asks for a tulsi plant. What will you do?', ['Get the plant and gift it to the customer', 'Tell customer that it is not part of the scope', 'Buy it and reimburse it from the customer']],
    ],
  },
};
module.exports = { ROLES, TOPICS, SHARED };
