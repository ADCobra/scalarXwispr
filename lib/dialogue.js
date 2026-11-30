const NAMES = {
  hi: { smoke: 'dhuan', fire: 'aag', crack: 'daraar', subsidence: 'zameen dhansna', heat: 'garam zameen', gas: 'gas ya badbu',
        children: 'bachche', school: 'school', homes: 'ghar', people: 'log', elderly: 'buzurg', 'public place': 'public jagah',
        High: 'bahut zaroori', Medium: 'zaroori', Low: 'kam zaroori' },
  en: { smoke: 'smoke', fire: 'fire', crack: 'cracks', subsidence: 'ground sinking', heat: 'hot ground', gas: 'gas or bad smell',
        children: 'children', school: 'a school', homes: 'homes', people: 'people', elderly: 'elderly people', 'public place': 'a public place',
        High: 'high', Medium: 'medium', Low: 'low' },
  bn: { smoke: 'dhonya', fire: 'agun', crack: 'phatol', subsidence: 'mati dhose jawa', heat: 'gorom mati', gas: 'gas ba gondho',
        children: 'bachcha', school: 'school', homes: 'bari', people: 'lok', elderly: 'boyosko', 'public place': 'public jayga',
        High: 'khub joruri', Medium: 'joruri', Low: 'kom joruri' }
};

const STATUS = {
  hi: { New: 'Aapki report mil gayi hai, team jaldi dekhegi.', 'Team sent': 'Team aapke ilaake mein bhej di gayi hai.', Resolved: 'Yeh samasya hal kar di gayi hai.' },
  en: { New: 'Your report has been received and will be checked soon.', 'Team sent': 'A team has been sent to your area.', Resolved: 'This problem has been resolved.' },
  bn: { New: 'Apnar report peyechhi, team taratari dekhbe.', 'Team sent': 'Apnar elakay team pathano hoyechhe.', Resolved: 'Somossa somadhan hoyechhe.' }
};

const join = (lang, list) => list.map(x => NAMES[lang][x] || x).join(lang === 'en' ? ' and ' : lang === 'bn' ? ' ar ' : ' aur ');

function readBack(p, lang = 'hi') {
  const L = NAMES[lang] ? lang : 'hi';
  const where = [p.locality, p.landmark].filter(Boolean).join(', ');
  if (L === 'en') return `You reported ${join(L, p.hazards)}${where ? ` at ${where}` : ''}${p.peopleAtRisk.length ? `, near ${join(L, p.peopleAtRisk)}` : ''}. Is this correct? Say yes or no.`;
  if (L === 'bn') return `Apni bollen${where ? ` — ${where}:` : ':'} ${join(L, p.hazards)}${p.peopleAtRisk.length ? `, kachhe ${join(L, p.peopleAtRisk)}` : ''}. Eta ki thik? Hyan ba na bolun.`;
  return `Aapne bataya${where ? ` — ${where}:` : ':'} ${join(L, p.hazards)}${p.peopleAtRisk.length ? `, paas mein ${join(L, p.peopleAtRisk)}` : ''}. Kya yeh sahi hai? Haan ya nahi boliye.`;
}

function followUp(p, lang = 'hi') {
  const L = NAMES[lang] ? lang : 'hi';
  if (p.missing.includes('hazard') || (p.hazards.length && p.confidence < 0.55)) {
    return {
      field: 'hazard',
      hi: 'Theek se samajh nahi aaya. Kya aapko dhuan ya aag dikh rahi hai, ya zameen phat ya dhans rahi hai?',
      en: 'I did not fully understand. Do you see smoke or fire, or is the ground cracking or sinking?',
      bn: 'Thik bujhte parini. Apni ki dhonya ba agun dekhchhen, na mati phatchhe ba dhose jachhe?'
    }[L];
  }
  if (p.missing.includes('place')) {
    return {
      field: 'place',
      hi: 'Yeh kis jagah ki baat hai? Mohalle ya paas ki kisi jagah ka naam boliye.',
      en: 'Where is this? Say the name of the area or a nearby landmark.',
      bn: 'Eta kon jaygay? Parar naam ba kachher kono jaygar naam bolun.'
    }[L];
  }
  return null;
}

function followUpInfo(p, lang) {
  const text = followUp(p, lang);
  if (!text) return null;
  return { field: p.missing.includes('hazard') || (p.hazards.length && p.confidence < 0.55) ? 'hazard' : 'place', text };
}

function confirmation(ticket, lang = 'hi') {
  const n = ticket.replace('JB-', '').replace(/^0+/, '');
  return {
    hi: `Aapki report darj ho gayi hai. Ticket number J B ${n}. Team ko bhej diya gaya hai.`,
    en: `Your report is registered. Ticket number J B ${n}. It has been sent to the team.`,
    bn: `Apnar report jama hoyechhe. Ticket number J B ${n}. Team-ke pathano hoyechhe.`
  }[NAMES[lang] ? lang : 'hi'];
}

function statusLine(report, lang = 'hi') {
  const L = STATUS[lang] ? lang : 'hi';
  const base = STATUS[L][report.status] || STATUS[L].New;
  const note = report.officer_note ? (L === 'en' ? ` Officer note: ${report.officer_note}` : L === 'bn' ? ` Officer-er note: ${report.officer_note}` : ` Officer ka sandesh: ${report.officer_note}`) : '';
  const n = report.id.replace('JB-', '').replace(/^0+/, '');
  const team = report.team && report.status !== 'Resolved' ? ` ${L === 'en' ? 'Assigned team' : L === 'bn' ? 'Dayitte' : 'Team'}: ${report.team.name}.` : '';
  const up = report.escalated && report.status !== 'Resolved'
    ? { hi: ' Senior officer ko bhi bataya gaya hai.', en: ' A senior officer has also been told.', bn: ' Senior officer-keo janano hoyechhe.' }[L] : '';
  return `Ticket J B ${n}. ${base}${team}${up}${note}`;
}

module.exports = { readBack, followUp: followUpInfo, confirmation, statusLine, NAMES };
