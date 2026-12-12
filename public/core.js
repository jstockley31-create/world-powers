// World Powers — game rules. The SERVER runs every change; browsers only use this file to display numbers.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.WPCore = factory(); })(this, function () {
'use strict';
const MIN = 60e3, HOUR = 36e5, TICK = 10 * MIN, TICKS_PER_YEAR = 144; // one game year = one real day
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const RES = { food: { n: 'Food', p: 50 }, oil: { n: 'Oil', p: 120 }, steel: { n: 'Steel', p: 100 }, goods: { n: 'Goods', p: 200 }, mun: { n: 'Munitions', p: 760 } };
const rName = r => r === 'mun' ? 'munitions' : r;
// MUNITIONS: made on the Military page from steel and oil, stored up ahead of time, and spent by missile strikes, special attacks and dirty bombs.
// Each order is limited by the factories' hourly output, and the depots only hold so much; the world market only sells up to the free depot space.
const MUN = { steel: 2, oil: 1, cash: 300, start: 300, batch: n => 200 + 10 * Math.floor((n && n.tech) || 0), cap: n => Math.round((1000 + 40 * Math.floor((n && n.tech) || 0)) * (1 + .3 * Math.max(0, Math.min(5, ((n && n.up && n.up.lvl) || {}).store || 0)))) };
const TYPE = {
  F: { n: 'Farmland', p: { food: 30 } }, O: { n: 'Oil fields', p: { oil: 15, food: 5 } }, M: { n: 'Mining region', p: { steel: 15, food: 5 } },
  I: { n: 'Industrial region', p: { goods: 12, food: 5 } }, P: { n: 'Plains', p: { food: 15 }, cash: 1 }, D: { n: 'Desert', p: { food: 4 }, cash: 1 }
};
const CAPP = { food: 25, goods: 10, oil: 5, steel: 5 };
const RANKS = [[0, 'Chieftain'], [100, 'Elder'], [300, 'Mayor'], [700, 'Governor'], [1500, 'Senator'], [3000, 'Prime Minister'], [6000, 'President'], [12000, 'Sovereign'], [25000, 'Emperor'], [50000, 'Supreme Leader'], [100000, 'World Power']];
const GOV = {
  dem: { n: 'Democracy', ap: 6, st: 0, inc: 1.05, mil: 1, res: 1.15, d: '+5% tax revenue and faster research. Approval bonus. Elections every 3 days. Wars cost twice the approval.' },
  mon: { n: 'Monarchy', ap: 0, st: 12, inc: 1, mil: 1.05, res: 1, d: 'Highly stable. Small military bonus. No elections.' },
  dic: { n: 'Dictatorship', ap: -8, st: 6, inc: .95, mil: 1.15, res: .9, d: '+15% military strength; war barely dents approval. Lower approval and income. No elections.' },
  com: { n: 'Communist State', ap: -3, st: 6, inc: 1, mil: 1.05, res: 1, cheap: .75, d: 'Recruiting and construction cost 25% less. Lower approval. No elections.' }
};
// map colours only past season champions may use
const CHAMP_COLORS = ['#ffc93c', '#e3ebf5'], CHAMP_COLOR_NAMES = { '#ffc93c': 'Champion gold', '#e3ebf5': 'Platinum' };
// Dec 10: HONORS the owner gives a nation (the World Council's choices). Each brings a profile frame, a ribbon, a flag frame on the map and a colour only it may use.
const HONORS = { peace: { n: 'World Peacekeeper', ic: '🕊', d: 'Chosen by the nations of the world to mediate disputes and keep the peace.', color: '#5eb8e6', cn: 'Peacekeeper blue' },
  guardian: { n: 'Guardian of Nations', ic: '🛡', d: 'Honoured by the world for defending smaller nations.', color: '#3ecf8e', cn: 'Guardian green' },
  founder: { n: 'Founding Nation', ic: '🏛', d: 'One of the nations that built this world from its first days.', color: '#b08d57', cn: 'Founder bronze' },
  hero: { n: 'Hero of the World', ic: '⭐', d: 'Honoured by the World Council for an act that changed the world.', color: '#ff7eb6', cn: 'Hero rose' } }; // each honor has one holder at a time; the owner gives and takes them away on the admin page (Honors tab)
const honorOf = n => (n && n.honor && HONORS[n.honor] ? n.honor : null);
const isChampion = n => !!n && ((n.badges || []).some(b => b.k === 'champion') || (n.titles || []).some(t => t.r === 1));
const COLORS = ['#c8553d', '#3f88c5', '#44af69', '#d4a64a', '#8e6fd8', '#e07a9c', '#2ab7a9', '#e88d3f', '#6c8ead', '#b5c44a', '#a23b72', '#5b6ee1', '#d65f5f', '#4f9d8f', '#c69c6d', '#7fb3d5',
  /* Dec 3: 24 more */ '#ff6b6b', '#ff9f1c', '#ffd166', '#06d6a0', '#118ab2', '#1b998b', '#ef476f', '#7209b7', '#8338ec', '#4cc9f0', '#f72585', '#b5179e', '#2d6a4f', '#95d5b2', '#bc6c25', '#dda15e', '#606c38', '#c77dff', '#9d0208', '#e85d04', '#00b4d8', '#90be6d', '#577590', '#f94144'];
const ACTS = [
  { k: 'tax', s: 'Taxes', n: 'Collect Taxes', i: 'coins', cd: 3, xp: 5 },
  { k: 'prod', s: 'Production', n: 'Boost Production', i: 'factory', cd: 5, xp: 6 },
  { k: 'recruit', s: 'Army', n: 'Recruit Troops', i: 'recruit', cd: 4, xp: 5 },
  { k: 'navy', s: 'Navy', n: 'Build Warships', i: 'ship', cd: 8, xp: 8 },
  { k: 'air', s: 'Air Force', n: 'Build Aircraft', i: 'plane', cd: 8, xp: 8 },
  { k: 'tanks', s: 'Armor', n: 'Build Tanks', i: 'tank', cd: 8, xp: 8 },
  { k: 'expand', s: 'Expand', n: 'Expand Borders', i: 'expand', cd: 10, xp: 20 },
  { k: 'research', s: 'Research', n: 'Fund Research', i: 'flask', cd: 15, xp: 15 },
  { k: 'drill', s: 'Exercises', n: 'Military Exercises', i: 'target', cd: 8, xp: 8 },
  { k: 'infra', s: 'Infrastructure', n: 'Build Infrastructure', i: 'build', cd: 20, xp: 15 },
  { k: 'fort', s: 'Fortify', n: 'Fortify Borders', i: 'fort', cd: 30, xp: 15 },
  { k: 'spies', s: 'Spies', n: 'Train Agents', i: 'eye', cd: 15, xp: 8 },
  { k: 'rally', s: 'Address', n: 'Address the Nation', i: 'mega', cd: 15, xp: 15 },
  { k: 'campaign', s: 'Campaign', n: 'Election Campaign', i: 'vote', cd: 30, xp: 12, dem: true },
  { k: 'daily', s: 'Aid', n: 'International Aid', i: 'gift', cd: 1440, xp: 50 }
];
const DEFCFG = { cd: 1, income: 1, xp: 1, protectH: 48, war: true, signups: true, motd: '', bots: 12, botWar: 'yes', botRetire: true, electionH: 72, eventsOn: true, conquest: true, lastStandH: 24, weakRule: false, councilAuto: false, nukeTest: false, aiBoss: true, donateUrl: 'https://paypal.me/striphesstockgame' };
// Chain events: a crisis that unfolds over several decisions. An option's third element names the next step.
const CHAINS = {
  strike1: { t: 'General strike', d: 'The national federation of unions has called a general strike over wages and rising prices. Ports and factories are shutting down.', o: [['Open wage negotiations', { tr: -1, ap: 3 }, 'strike2a'], ['Declare the strike illegal', { st: -4, ap: -6 }, 'strike2b'], ['Wait it out', { gdp: -1, ap: -2 }, 'strike2c']] },
  strike2a: { t: 'Union raises its demands', d: 'Talks are going well, but union leaders now also want a pension guarantee before anyone returns to work.', o: [['Agree to the pension guarantee', { tr: -2, ap: 5, st: 3 }], ['Hold firm on wages only', { ap: -2 }, 'strike3'], ['Ask an independent mediator', { tr: -.5, st: 2, ap: 2 }]] },
  strike2b: { t: 'Clashes at the ports', d: 'Police and strikers clashed overnight at the main port. Footage of the violence is everywhere.', o: [['Deploy the army to restore order', { st: 3, ap: -8, troops: -40 }], ['Withdraw police and reopen talks', { ap: 2, st: -3 }, 'strike2a'], ['Arrest the strike leaders', { st: -6, ap: -5, aggr: 3 }, 'strike3']] },
  strike2c: { t: 'The strike drags on', d: 'Three weeks in, shelves are emptying and exporters are losing contracts abroad.', o: [['Make a generous offer', { tr: -2.5, ap: 4, st: 4 }], ['Bring in replacement workers', { gdp: 1, ap: -6, st: -4 }, 'strike3'], ['Keep waiting', { gdp: -2, food: -150, ap: -3 }]] },
  strike3: { t: 'Nationwide shutdown', d: 'Other sectors have joined in solidarity. The country has nearly ground to a halt.', o: [['Concede to every demand', { tr: -3, ap: 6, st: 5, infl: 1 }], ['Call early elections', { ap: 3, st: -5 }], ['Impose a state of emergency', { st: -8, ap: -10, aggr: 5 }]] },
  scandal1: { t: 'Corruption allegations', d: 'Investigative journalists allege that your finance minister accepted bribes from a construction company.', o: [['Dismiss the minister immediately', { st: -2, ap: 2 }], ['Defend the minister publicly', { ap: -4 }, 'scandal2a'], ['Order an independent inquiry', { tr: -.5 }, 'scandal2b']] },
  scandal2a: { t: 'More evidence emerges', d: 'Leaked bank records appear to show payments to the minister — and to two of your other officials.', o: [['Fire all three', { st: -4, ap: 3 }], ['Call the leaks a smear campaign', { ap: -7, st: -3 }, 'scandal3'], ['Resign the finance portfolio yourself', { ap: 1, st: -2 }]] },
  scandal2b: { t: 'Inquiry report', d: 'The inquiry finds the minister guilty, but clears the rest of the government. Opposition parties say it was a whitewash.', o: [['Publish the full report', { ap: 4, st: 2 }], ['Publish a summary only', { ap: -2 }], ['Pass anti-corruption laws', { tr: -1, ap: 5, gdp: .5 }]] },
  scandal3: { t: 'Mass protests', d: 'Tens of thousands march against corruption in the capital, demanding your resignation.', o: [['Reshuffle the whole cabinet', { st: -3, ap: 4 }], ['Disperse the protests', { st: -6, ap: -8, aggr: 4 }], ['Promise a referendum on reform', { ap: 6, st: -2 }]] },
  chip1: { t: 'Microchip breakthrough', d: 'A domestic startup has designed a chip far ahead of anything else on the market. It needs money to scale up.', o: [['Fund a national chip program', { tr: -2 }, 'chip2a'], ['Let private investors handle it', { gdp: .5 }, 'chip2b'], ['Sell the design abroad', { tr: 3, tech: -1 }]] },
  chip2a: { t: 'The first factory', d: 'The state-backed factory is ready, but it needs rare materials and skilled engineers.', o: [['Import engineers and materials', { tr: -1.5, steel: -60 }, 'chip3'], ['Train local engineers instead', { edu: 4, tr: -1 }, 'chip3'], ['Scale back the program', { tr: 1, ap: -2 }]] },
  chip2b: { t: 'Foreign takeover bid', d: 'A foreign conglomerate offers to buy the startup outright, with a huge payout to its founders.', o: [['Allow the sale', { tr: 1.5, gdp: -.5 }], ['Block it on security grounds', { st: 2, aggr: 2 }, 'chip3'], ['Take a government stake', { tr: -1 }, 'chip3']] },
  chip3: { t: 'Chips go global', d: 'The chips are a hit. Orders pour in from around the world.', o: [['Invest profits in research', { tech: 1, edu: 3 }], ['Cut taxes with the windfall', { ap: 5, tr: 1 }], ['Build export capacity', { gdp: 2, goods: 120, unemp: -1 }]] },
  drought1: { t: 'Severe drought', d: 'The rainy season has failed. Farmers warn of a poor harvest and reservoirs are falling fast.', o: [['Buy emergency food imports', { tr: -1.5, food: 250 }, 'drought2a'], ['Ration water nationwide', { ap: -4, food: 80 }, 'drought2b'], ['Do nothing and hope for rain', { food: -150 }, 'drought2c']] },
  drought2a: { t: 'Import prices soar', d: 'Other nations are buying too. Grain prices on world markets have doubled.', o: [['Keep buying', { tr: -2, food: 200, ap: 2 }], ['Build desalination plants', { tr: -2.5, infra: 1, health: 2 }], ['Subsidise drought-resistant crops', { tr: -1, gdp: .5 }]] },
  drought2b: { t: 'Farmers protest', d: 'Farmers block highways with tractors, saying rationing is ruining them.', o: [['Compensate farmers', { tr: -1.5, ap: 4 }], ['Exempt agriculture from rationing', { food: 120, ap: -2, health: -2 }], ['Clear the roads', { st: -4, ap: -5 }]] },
  drought2c: { t: 'Famine warnings', d: 'Aid agencies warn of famine in rural regions. Food prices are climbing quickly.', o: [['Emergency aid program', { tr: -3, food: 300, ap: 3 }], ['Ask the world for help', { food: 200, st: -2 }], ['Blame the previous government', { ap: -6, st: -4, pop: -1 }]] },
  refugee1: { t: 'Refugees at the border', d: 'A civil war abroad has sent tens of thousands of refugees to your border, asking for shelter.', o: [['Open the border', { pop: 2, ap: -3, tr: -1 }, 'refugee2a'], ['Build camps at the border', { tr: -1.5, st: 1 }, 'refugee2b'], ['Close the border', { ap: 2, aggr: 3 }]] },
  refugee2a: { t: 'Integration challenges', d: 'Newcomers need housing, jobs and language classes. Some towns are struggling.', o: [['Fund an integration program', { tr: -1.5, unemp: -1, ap: 3 }], ['Fast-track work permits', { gdp: 1, unemp: 1, ap: -2 }], ['Leave it to local towns', { st: -3, ap: -2 }]] },
  /* Dec 9: nine more stories */
  heist1: { t: 'The crown jewels are gone', d: 'The national museum was robbed overnight. The thieves left a single white glove.', o: [['Put your best detective on it', { tr: -.4 }, 'heist2a'], ['Offer a huge reward', { tr: -1 }, 'heist2b'], ['Say the jewels are away being cleaned', { st: -1 }, 'heist2c']] },
  heist2a: { t: 'The detective has a suspect', d: 'The trail leads to a famous art collector with friends in your cabinet.', o: [['Raid the mansion', { risk: .6, ok: { ap: 6, st: 3 }, bad: { ap: -4, st: -2 } }], ['Wait for more proof', { st: 1 }, 'heist3'], ['Warn the collector privately', { ap: -3, tr: 1 }]] },
  heist2b: { t: 'A thousand false tips', d: 'The reward has flooded the police with sightings, including one from a talking dog.', o: [['Follow every lead', { tr: -.6 }, 'heist3'], ['Double the reward', { tr: -1, ap: 1 }, 'heist3'], ['Call it off', { ap: -3 }]] },
  heist2c: { t: 'The cover story leaks', d: 'A cleaner told the newspapers the display case is empty.', o: [['Admit everything', { ap: 2, st: -1 }, 'heist2a'], ['Blame foreign agents', { aggr: 3, ap: -1 }], ['Show the replicas', { risk: .4, ok: { ap: 2 }, bad: { ap: -6 } }]] },
  heist3: { t: 'The jewels are offered for sale', d: 'A go-between offers to sell the jewels back, no questions asked.', o: [['Pay the ransom', { tr: -1.5, ap: 3 }], ['Set a trap', { risk: .55, ok: { ap: 7, st: 3 }, bad: { ap: -5 } }], ['Refuse to deal with thieves', { st: 2, ap: -2 }]] },
  mono1: { t: 'A mystery monolith', d: 'A mirror-bright metal pillar has appeared in the wilderness. Nobody saw it arrive.', o: [['Send scientists', { tr: -.3 }, 'mono2a'], ['Send the army', { train: 1 }, 'mono2b'], ['Sell tickets', { tr: .6 }, 'mono2a']] },
  mono2a: { t: 'A second monolith', d: 'Another pillar has appeared, this time in the capital’s main park. It hums.', o: [['Study the hum', { risk: .5, ok: { tech: 2 }, bad: { tr: -.8 } }], ['Fence it off', { st: 1 }], ['Let children climb on it', { ap: 3 }, 'mono3']] },
  mono2b: { t: 'The monolith vanished', d: 'The soldiers guarding it swear it was there at midnight and gone at one.', o: [['Order an inquiry', { tr: -.3, st: 1 }], ['Say it was an art project', { ap: 1 }], ['Search the skies', { tr: -.5, tech: 1 }, 'mono3']] },
  mono3: { t: 'An artist confesses', d: 'A sculptor says the pillars are hers, and she has forty more ready.', o: [['Commission them all', { tr: -1, ap: 4, gdp: 1 }], ['Fine her for littering', { tr: .2, ap: -3 }], ['Give her a national prize', { ap: 3, edu: 1 }]] },
  bubble1: { t: 'Everyone is buying tulip bulbs', d: 'Prices for a rare tulip have gone up a hundredfold. People are selling their houses to buy bulbs.', o: [['Warn the public', { ap: -1 }, 'bubble2a'], ['Tax every sale', { tr: 1.5 }, 'bubble2b'], ['Buy some for the treasury', { tr: -1 }, 'bubble2b']] },
  bubble2a: { t: 'Nobody listened', d: 'Your warning was laughed at. Prices doubled again this week.', o: [['Ban bulb trading', { ap: -4, st: 2 }], ['Let it run', {}, 'bubble3'], ['Warn them again, louder', { ap: -1, st: 1 }, 'bubble3']] },
  bubble2b: { t: 'The treasury is making a fortune', d: 'Bulb money is pouring in. Your finance minister wants to borrow against it.', o: [['Cash out now', { tr: 2.5 }], ['Borrow against it', { debt: 2 }, 'bubble3'], ['Hold on a little longer', { risk: .4, ok: { tr: 4 }, bad: { tr: -2 } }]] },
  bubble3: { t: 'The tulip crash', d: 'Prices fell ninety percent in a morning. Crowds are outside the banks.', o: [['Compensate small savers', { tr: -2, ap: 5 }], ['Guarantee the banks only', { tr: -1.2, st: 3, ap: -2 }], ['Let losers lose', { ap: -6, st: -3, tr: .5 }]] },
  island1: { t: 'A new island', d: 'An undersea volcano has raised an island right on the edge of your waters. A neighbour says it is theirs.', o: [['Land a survey team', { tr: -.4, aggr: 2 }, 'island2a'], ['Propose sharing it', { aggr: -3 }, 'island2b'], ['Ignore it', {}]] },
  island2a: { t: 'Two flags on one island', d: 'Your team woke to find a rival camp and a rival flag fifty metres away.', o: [['Invite them to dinner', { aggr: -4, ap: 2 }, 'island2b'], ['Send a warship', { risk: .5, ok: { ap: 4, aggr: 3 }, bad: { aggr: 7, ap: -2 } }], ['Hold a football match for it', { risk: .5, ok: { ap: 6 }, bad: { ap: 1 } }]] },
  island2b: { t: 'The island is sinking', d: 'Geologists say the island will wash away within a year.', o: [['Make it a joint science station', { tr: -.6, tech: 1, aggr: -3 }], ['Sell “last chance” cruises', { tr: 1 }], ['Shore it up with concrete', { tr: -2, steel: -60, ap: 2 }]] },
  mutiny1: { t: 'Garrison refuses orders', d: 'A remote garrison has not been paid in three months and has stopped answering the radio.', o: [['Fly out with the back pay', { tr: -1, ap: 2 }], ['Send loyal troops', { train: 1 }, 'mutiny2a'], ['Cut their supplies', { st: -1 }, 'mutiny2b']] },
  mutiny2a: { t: 'Soldier against soldier', d: 'The two forces are dug in a kilometre apart. Neither commander wants to fire first.', o: [['Order the assault', { risk: .5, ok: { st: 4 }, bad: { troops: -120, st: -4, ap: -4 } }], ['Offer an amnesty', { st: 2, ap: 2 }], ['Go there yourself', { risk: .6, ok: { ap: 7, st: 4 }, bad: { ap: -3 } }]] },
  mutiny2b: { t: 'The garrison declares a republic', d: 'The hungry garrison has declared the valley an independent state and printed stamps.', o: [['Laugh, then pay them', { tr: -1.2, ap: 3 }], ['Blockade the valley', { st: -2, ap: -2, tr: .4 }], ['Recognize it for a week', { ap: 4, st: -2 }]] },
  cult1: { t: 'The prophet of the mountain', d: 'A hermit predicts the end of the world next month. Thousands are selling up and climbing the mountain.', o: [['Send food and tents', { tr: -.6, ap: 2 }, 'cult2a'], ['Arrest the hermit', { ap: -3, st: 1 }, 'cult2b'], ['Do nothing', {}, 'cult2a']] },
  cult2a: { t: 'The day arrives', d: 'It is the day of the prophecy. Nothing has happened, and the crowd is cold and embarrassed.', o: [['Buses home for everyone', { tr: -.5, ap: 4 }], ['Buy back their homes for them', { tr: -1.5, ap: 6 }], ['Let them walk', { ap: -2 }]] },
  cult2b: { t: 'A martyr', d: 'The arrest made the hermit famous. Followers are camped outside the jail singing.', o: [['Release the hermit', { ap: 2, st: -1 }, 'cult2a'], ['Hold firm', { st: 1, ap: -4 }], ['Debate the hermit on television', { risk: .5, ok: { ap: 6, edu: 1 }, bad: { ap: -4 } }]] },
  ai1: { t: 'The machine that answers everything', d: 'A start-up’s chatbot is now writing the laws your ministers present to cabinet.', o: [['Ban it in government', { st: 1 }, 'ai2a'], ['Make it an advisor', { tech: 1 }, 'ai2b'], ['Buy the company', { tr: -1.5, tech: 1 }, 'ai2b']] },
  ai2a: { t: 'Ministers are cheating', d: 'Half the cabinet is still using the machine in secret. Their speeches all sound the same.', o: [['Make them write by hand', { ap: 2, gdp: -1 }], ['Lift the ban', { tech: 1, ap: -1 }, 'ai2b'], ['Sack the worst offender', { st: 1 }]] },
  ai2b: { t: 'The machine wants a vote', d: 'Asked how to improve the country, the machine proposed giving itself a seat in parliament.', o: [['A seat with no vote', { ap: 3, tech: 1 }], ['Switch it off', { ap: 1, tech: -1 }], ['Let the people decide', { risk: .5, ok: { ap: 5, tech: 1 }, bad: { st: -3 } }]] },
  hero1: { t: 'An unlikely champion', d: 'A village team of bakers and postmen has reached the final of the continental cup.', o: [['Fly the whole village to the final', { tr: -.5, ap: 4 }, 'hero2'], ['Declare a holiday for the match', { gdp: -1, ap: 3 }, 'hero2'], ['Wish them luck', { ap: 1 }, 'hero2']] },
  hero2: { t: 'The final', d: 'Ninety minutes gone, the score is level, and your bakers have a penalty.', o: [['Watch through your fingers', { risk: .5, ok: { ap: 8, st: 2 }, bad: { ap: 2 } }], ['Promise them medals whatever happens', { ap: 4 }], ['Phone the goalkeeper’s mother', { risk: .3, ok: { ap: 10 }, bad: { ap: 1 } }]] },
  goldr1: { t: 'Gold fever', d: 'Nuggets the size of plums have been found in a northern river. Half the civil service has left for the hills.', o: [['Sell licences', { tr: 1.5 }, 'goldr2a'], ['Send the state mining company', { tr: -1 }, 'goldr2b'], ['Close the river', { ap: -3, st: 1 }]] },
  goldr2a: { t: 'Boom town', d: 'A lawless town of fifty thousand has sprung up in a month. It has nine saloons and no sewers.', o: [['Send a governor and police', { tr: -1, st: 3 }], ['Build it properly', { tr: -2, pop: 1, gdp: 1 }], ['Let it be', { st: -3, tr: 1 }]] },
  goldr2b: { t: 'The seam runs out', d: 'The state company’s engineers say the gold is nearly gone already.', o: [['Tell the truth', { ap: 1, st: 1 }], ['Sell the mine quickly', { risk: .6, ok: { tr: 3 }, bad: { ap: -4, tr: .5 } }], ['Keep digging', { risk: .25, ok: { tr: 4 }, bad: { tr: -1.5 } }]] },
  refugee2b: { t: 'Camp conditions', d: 'Reports describe overcrowding and disease in the border camps. Aid groups are calling for action.', o: [['Improve the camps', { tr: -1.5, health: 2, ap: 2 }], ['Resettle refugees across the country', { pop: 1.5, ap: -3 }, 'refugee2a'], ['Restrict press access', { st: -2, ap: -5 }]] }
};
const CHAIN_STARTS = ['strike1', 'scandal1', 'chip1', 'drought1', 'refugee1', 'heist1', 'mono1', 'bubble1', 'island1', 'mutiny1', 'cult1', 'ai1', 'hero1', 'goldr1'];
// Dec 9: LEGENDARY incidents. Each can happen to a nation only once in a world (n.leg), about one new decision in thirty. The stakes are several times a normal decision.
const LEGENDS = {
  comet: { t: 'The Great Comet', d: 'A comet brighter than the moon hangs over your capital, as it last did nine hundred years ago. The whole nation is in the streets.', o: [['Declare a week of festival', { ap: 12, st: 5, gdp: -1 }], ['Name it after the nation and fund an observatory', { tr: -2, tech: 2, edu: 6 }], ['Tell the people it is an omen of greatness', { risk: .6, ok: { ap: 15, st: 8 }, bad: { ap: -6, st: -6 } }]] },
  wreck: { t: 'The treasure fleet is found', d: 'Divers have found a fleet of treasure ships that sank four centuries ago, holds still full.', o: [['Raise it all for the treasury', { tr: 8 }], ['Half to the treasury, half to a museum', { tr: 4, ap: 8, edu: 3 }], ['Leave it as a grave and a monument', { ap: 10, st: 6 }]] },
  genius: { t: 'A once-in-a-century mind', d: 'A young engineer from a farming village has handed your academy three inventions that should not be possible yet.', o: [['Give her a laboratory and a blank cheque', { tr: -3, tech: 4 }], ['Put her in charge of the academy', { tech: 2, edu: 8 }], ['Sell her inventions to the world', { tr: 7, tech: 1 }]] },
  twins: { t: 'The lost valley returns', d: 'A valley cut off by a landslide generations ago has been reached again. Its people still fly your old flag.', o: [['Welcome them home with a road and schools', { tr: -2, pop: 3, ap: 10 }], ['Let them keep their old ways', { pop: 2, st: 6, ap: 5 }], ['Make their valley a national park', { ap: 6, gdp: 2 }]] },
  oracle: { t: 'The sealed library', d: 'Under the old palace, builders have opened a library sealed for a thousand years. Its scrolls describe medicines and machines nobody remembers.', o: [['Translate everything', { tr: -2, tech: 3, health: 8 }], ['Open it to the scholars of the world', { tech: 2, aggr: -10, ap: 6 }], ['Keep its secrets for the state', { tech: 3, st: 4, ap: -3 }]] },
  storm: { t: 'The storm of the century', d: 'A storm larger than any on record is two days from your coast. This is the decision you will be remembered for.', o: [['Evacuate everyone, whatever it costs', { tr: -4, ap: 12, st: 6 }], ['Reinforce and shelter in place', { risk: .55, ok: { ap: 10, st: 8, tr: -1.5 }, bad: { pop: -2, gdp: -4, ap: -8 } }], ['Trust the sea walls', { risk: .3, ok: { ap: 6 }, bad: { pop: -3, gdp: -6, ap: -12, st: -8 } }]] },
  crown: { t: 'An empire’s crown is offered', d: 'The last heir of a vanished empire, childless and dying, offers its crown and its claims to you.', o: [['Accept the crown', { ap: 8, aggr: 8, st: 4 }], ['Accept it for the museum only', { ap: 8, edu: 2 }], ['Decline with honour', { aggr: -12, st: 6 }]] },
  vein: { t: 'The mother lode', d: 'Miners have broken into the richest seam of metal ever recorded, right under your second city.', o: [['Mine it carefully over decades', { steel: 400, gdp: 2, st: 3 }], ['Dig fast', { steel: 800, tr: 3, ap: -4, health: -4 }], ['Move the city first', { tr: -3, steel: 600, ap: 4 }]] } };
// Generals: earned in victory, lost in defeat
const GEN_FIRST = ['Alexei', 'Maren', 'Tomas', 'Ilse', 'Rafael', 'Noor', 'Kenji', 'Elena', 'Viktor', 'Amara', 'Dario', 'Sven', 'Lucia', 'Omar', 'Hana', 'Felix', 'Ines', 'Bram', 'Yara', 'Casimir', 'Petra', 'Malik', 'Astrid', 'Jonah'];
const GEN_LAST = ['Varga', 'Holm', 'Okafor', 'Brandt', 'Castell', 'Rourke', 'Sato', 'Lindqvist', 'Marek', 'Duarte', 'Haddad', 'Novak', 'Ferreira', 'Kowal', 'Abara', 'Strand', 'Morel', 'Tanaka', 'Ilic', 'Rayne', 'Vasquez', 'Achterberg'];
const GEN_TYPES = { attack: { n: 'Field marshal', d: '+4% attack strength per star' }, defense: { n: 'Defense commander', d: '+4% defense in every province per star' }, logistics: { n: 'Quartermaster general', d: 'Distant attacks: 10% smaller penalty and cost per star' } };
const LAWS = {
  conscription: { n: 'Conscription', d: 'Every citizen serves: recruit 50% more soldiers per batch and your troop limit rises from 4% to 6% of the population. Approval drifts 5 lower.', ap: -5 },
  healthcare: { n: 'Universal healthcare', d: 'Health drifts 15 higher (faster population growth) and approval +3. Government spending costs 15% more.', ap: 3, health: 15, spend: 1.15 },
  education: { n: 'Free education', d: 'Education drifts 15 higher and research costs 15% less. Government spending costs 10% more.', edu: 15, research: .85, spend: 1.1 },
  censorship: { n: 'Press censorship', d: 'Stability drifts 8 higher. Approval drifts 4 lower, and enemy spies succeed more often against you.', st: 8, ap: -4 },
  greenEnergy: { n: 'Green energy', d: 'Oil consumption falls 40% and approval +2. GDP is 3% lower.', oil: .6, ap: 2, gdp: .97 },
  freeMarket: { n: 'Free market', d: 'Imports 3% cheaper, exports earn 3% more, GDP +3%. Unemployment drifts 1.5 points higher.', spread: .03, gdp: 1.03, unemp: 1.5 },
  martialLaw: { n: 'Martial law', d: 'Stability drifts 12 higher and your provinces defend 10% better. Approval drifts 10 lower and GDP is 4% lower.', st: 12, def: 1.1, ap: -10, gdp: .96 },
  businessTax: { n: 'Business tax cuts', d: 'Unemployment drifts 1.5 points lower and GDP +2%. Tax revenue is 10% lower.', unemp: -1.5, gdp: 1.02, tax: .9 }
};
const WONDERS = {
  exchange: { n: 'Global Stock Exchange', d: '+10% tax revenue and +3% GDP.', stages: 4, cost: { cash: 4e6, steel: 400, goods: 500 }, fx: { tax: 1.1, gdp: 1.03 } },
  space: { n: 'Space Program', d: 'Research costs 25% less and operations earn 20% more XP.', stages: 5, cost: { cash: 6e6, steel: 600, goods: 600, oil: 400 }, fx: { research: .75, xp: 1.2 } },
  wall: { n: 'Great Wall', d: 'Every province you hold defends 15% better.', stages: 4, cost: { cash: 3.5e6, steel: 1000 }, fx: { def: 1.15 } },
  olympics: { n: 'Olympic Games', d: '+6 approval and +4 stability for good, and +2% GDP from tourism.', stages: 3, cost: { cash: 3e6, goods: 600, food: 800 }, fx: { ap: 6, st: 4, gdp: 1.02 } },
  port: { n: 'Grand Global Port', d: 'Market fees cut in half for you, and trade bonuses count up to 7 partners instead of 5.', stages: 4, cost: { cash: 3.5e6, steel: 500, oil: 400 }, fx: { spread: .04, tcap: 2 } },
  // more megaprojects, so more nations can own one
  health: { n: 'World Health Institute', d: 'Health drifts 8 higher for good, and +2 approval.', stages: 4, cost: { cash: 5e6, goods: 700, food: 600 }, fx: { health: 8, ap: 2 } },
  univ: { n: 'Grand University', d: 'Education drifts 8 higher for good, and research costs 10% less.', stages: 4, cost: { cash: 5e6, goods: 800, steel: 300 }, fx: { edu: 8, research: .9 } },
  dam: { n: 'Three Rivers Dam', d: 'Produce 5% more food, oil, steel and goods, and burn 15% less oil.', stages: 5, cost: { cash: 4.5e6, steel: 900, goods: 300 }, fx: { prod: 1.05, oil: .85 } },
  reserve: { n: 'Central Reserve Bank', d: '+5% tax revenue and 1.5 points less unemployment.', stages: 4, cost: { cash: 6e6, goods: 400, steel: 300 }, fx: { tax: 1.05, unemp: -1.5 } },
  tower: { n: 'World Broadcasting Tower', d: '+4 approval and +3 stability for good, and operations earn 10% more XP.', stages: 3, cost: { cash: 3.5e6, steel: 500, goods: 500 }, fx: { ap: 4, st: 3, xp: 1.1 } },
  canal: { n: 'Intercontinental Canal', d: 'Market prices 3% better, trade bonuses count 1 more partner, and +2% GDP.', stages: 5, cost: { cash: 4e6, steel: 700, oil: 500 }, fx: { spread: .03, tcap: 1, gdp: 1.02 } },
  hyperloop: { n: 'Hyperloop Network', d: '+4% GDP and 1 point less unemployment.', stages: 4, cost: { cash: 5.5e6, steel: 800, oil: 300 }, fx: { gdp: 1.04, unemp: -1 } },
  ministry: { n: 'Ministry of Efficiency', d: 'Your national budget costs 6% less.', stages: 3, cost: { cash: 4e6, goods: 600, food: 400 }, fx: { spend: .94 } }
};
// WORLD WONDERS: one of each in the whole world. Hundreds of billions, built in four stages; the first nation to finish owns it
// for good, and anyone else racing for it gets half of what they spent back.
const UWONDERS = {
  orbital: { n: 'Orbital Space Station', ic: '🛰', d: 'Research costs 20% less and operations earn 15% more XP.', cost: 3e11, fx: { research: .8, xp: 1.15 } },
  worldbank: { n: 'World Bank Headquarters', ic: '🏦', d: '+8% tax revenue and +4% GDP.', cost: 4e11, fx: { tax: 1.08, gdp: 1.04 } },
  greatwall: { n: 'Great Wall of Nations', ic: '🧱', d: 'Every province you hold defends 20% better.', cost: 2.5e11, fx: { def: 1.2 } },
  fusion: { n: 'Fusion Power Grid', ic: '⚡', d: 'Burn 40% less oil and produce 8% more food, oil, steel and goods. Clean power: your emissions drop 30%.', cost: 3e11, fx: { oil: .6, prod: 1.08 } },
  plaza: { n: 'United Nations Plaza', ic: '🕊', d: '+8 approval and +6 stability for good.', cost: 2e11, fx: { ap: 8, st: 6 } },
  silk: { n: 'New Silk Road', ic: '🐫', d: 'Market prices 5% better, and trade bonuses count 3 more partners.', cost: 3.5e11, fx: { spread: .05, tcap: 3 } }
};
const UW = { stages: 4, stageH: 6, rank: 4, refund: .5, score: 2000 };
// GRAND PROJECTS: bold national gambles. Pay up front, wait, then they succeed or fail; a failure burns every dollar.
const GRAND = {
  // t = tier (1 starter, 2 major, 3 mega, 4 legendary); rk = rank needed (default: GRANDC.rank)
  statue: { n: 'Colossal Monument', ic: '🗽', t: 1, rk: 1, p: .9, cost: 5e8, h: 1, pr: 2, d: '+1 approval for good.', fx: { ap: 1 } },
  rail: { n: 'High-Speed Rail', ic: '🚄', t: 1, rk: 1, p: .85, cost: 2e9, h: 2, pr: 3, d: 'One more trade partner counts toward your trade bonus, for good.', fx: { tcap: 1 } },
  vaccine: { n: 'Vaccine Program', ic: '💉', t: 1, rk: 1, p: .85, cost: 4e9, h: 3, pr: 4, d: 'Health drifts 5 higher for good.', fx: { health: 5 } },
  univ: { n: 'World-Class Universities', ic: '🎓', t: 1, rk: 2, p: .8, cost: 8e9, h: 4, pr: 5, d: 'Education drifts 8 higher for good.', fx: { edu: 8 } },
  genome: { n: 'Human Genome Project', ic: '🧬', t: 2, p: .8, cost: 2e10, h: 6, pr: 8, d: 'Health drifts 10 higher for good.', fx: { health: 10 } },
  collider: { n: 'Super Collider', ic: '🔬', t: 2, p: .75, cost: 3e10, h: 8, pr: 10, d: 'Research costs 12% less for good.', fx: { research: .88 } },
  moon: { n: 'Moon Landing', ic: '🌕', t: 2, p: .7, cost: 6e10, h: 12, pr: 25, d: '+5 approval and +3 stability for good.', fx: { ap: 5, st: 3 } },
  fusion: { n: 'Fusion Reactor', ic: '⚛️', t: 3, p: .6, cost: 1e11, h: 16, pr: 30, d: 'Government spending costs 5% less and research 5% less, for good. Clean power: your emissions drop 30%.', fx: { spend: .95, research: .95 } },
  mars: { n: 'Mars Colony', ic: '🪐', t: 3, p: .5, cost: 1.5e11, h: 24, pr: 40, d: '+5% GDP and research 10% cheaper for good.', fx: { gdp: 1.05, research: .9 } },
  agi: { n: 'Artificial Superintelligence', ic: '🤖', t: 3, p: .4, cost: 2.5e11, h: 24, pr: 50, d: '+6% GDP, +6% tax revenue and 10% more operation XP for good.', fx: { gdp: 1.06, tax: 1.06, xp: 1.1 } },
  elevator: { n: 'Space Elevator', ic: '🛗', t: 4, p: .45, cost: 5e11, h: 30, pr: 70, d: '+4% tax revenue and two more trade partners count, for good.', fx: { tax: 1.04, tcap: 2 } },
  dyson: { n: 'Dyson Swarm', ic: '☀️', t: 4, p: .35, cost: 1e12, h: 36, pr: 100, d: '+5% GDP and +3% tax revenue for good.', fx: { gdp: 1.05, tax: 1.03 } },
  ark: { n: 'Interstellar Ark', ic: '🚀', t: 4, p: .25, cost: 5e12, h: 48, pr: 250, d: '+8 approval, +5 stability and 15% more operation XP for good.', fx: { ap: 8, st: 5, xp: 1.15 } }
};
const GRAND_TIER = { 1: 'Starter', 2: 'Major', 3: 'Mega', 4: 'Legendary' };
// WORLD STOCK EXCHANGE. Five companies and an index fund. Rules that keep it fair:
// - Nobody's trades move a price, so nothing can be pumped, dumped or handed to a friend.
// - An order never fills at the price on screen: it fills at the NEXT price, which does not exist yet when the order is placed.
//   Reacting to news faster than others, or to something you caused yourself, therefore earns nothing.
// - Each price step is a fair coin (no drift up or down), so no way of timing it wins on average, and every trade pays a fee.
// - Prices come from fresh randomness drawn at the moment of the step (nobody, the owner included, can know the next one),
//   and every step is chained to the one before by a fingerprint anyone can check.
const SX = { tickMin: 5, stepS: 1, fee: 0, min: 2.5e5, capGdp: .3, capFloor: 5e7, maxOrders: 6, perHour: 20, rank: 1, base: 100, splitHi: 600, splitLo: 6, splitX: 4, /* a backstop only: companies normally decide on splits at their earnings reports */ sm: .0035, clip: .015, budget: .03, budgetTicks: 86400, compN: 86400, /* one-second steps: a day is 86,400 of them */ loot: .25,
  secs: { MOIL: { n: 'Meridian Oil', ic: '🛢', b: 1, s: .0048 }, TITN: { n: 'Titan Steel', ic: '🏗', b: 1, s: .0045 }, AEGS: { n: 'Aegis Defense', ic: '🛡', b: .8, s: .005 }, NOVA: { n: 'Nova Technologies', ic: '🛰', b: 1.2, s: .0055 }, HRVS: { n: 'Harvest Foods', ic: '🌾', b: .7, s: .004 } },
  idx: { k: 'WPX', n: 'World Powers Index', ic: '🌐' },
  // what world events do to each company (a share of the price, before a random size of half to one and a half times)
  ev: { war: { n: 'War declared', AEGS: .015, MOIL: .008, TITN: .007, NOVA: -.006, HRVS: -.005 }, strike: { n: 'Strikes launched', AEGS: .006, MOIL: .003, NOVA: -.003 }, nuke: { n: 'Nuclear strike', AEGS: .015, MOIL: -.015, TITN: -.015, NOVA: -.015, HRVS: -.015 }, ntest: { n: 'Nuclear test', AEGS: .008, NOVA: -.004, HRVS: -.003 }, dis: { n: 'Natural disaster', HRVS: -.012, TITN: .007, MOIL: -.004 }, crisis: { n: 'World crisis', MOIL: -.012, TITN: -.012, NOVA: -.015, HRVS: -.01, AEGS: -.006 }, boss: { n: 'A Rising Power threatens the world', AEGS: .015, MOIL: .005, NOVA: -.008, HRVS: -.006, TITN: -.004 }, games: { n: 'World Games', NOVA: .009, HRVS: .007, TITN: .006, MOIL: .004 }, peace: { n: 'Peace signed', AEGS: -.01, NOVA: .007, HRVS: .006 }, space: { n: 'Space milestone', NOVA: .015, TITN: .006 }, oilUp: { n: 'Oil getting scarce', MOIL: .009 }, oilDn: { n: 'Oil getting cheaper', MOIL: -.009 }, steelUp: { n: 'Steel getting scarce', TITN: .009 }, steelDn: { n: 'Steel getting cheaper', TITN: -.009 }, foodUp: { n: 'Food getting scarce', HRVS: .009 }, foodDn: { n: 'Food getting cheaper', HRVS: -.009 } },
  // DIVIDENDS: shares held for a whole payout period earn a share of their price. Each company's yield follows the world: oil, steel and food
  // pay more when the world market runs short of them, defense pays more while wars rage, technology during the World Games and after space milestones.
  // A season pays more often and a little more, so holding is worth it in seven days too. Short sellers pay the dividend on the shares they owe.
  div: { h: 12, hS: 1, seasonX: 2, /* Nov 30: seasons pay every hour at twice the normal yield */ day: { MOIL: .0075, TITN: .0075, AEGS: .006, NOVA: .00525, HRVS: .009 } /* Dec 5: half as much again, so holding good companies is worth it next to lending money */, lo: .5, hi: 2 } };
const SXK = Object.keys(SX.secs);
// one price step. st = { p: {sec: price}, comp: {sec: running average of past event moves} }; z = standard normal numbers (one for the market, one per
// company); ev = [[kind, count, size 0.5..1.5]]. Returns the moves made. Pure: the same inputs always give the same step.
function sxStep(st, z, ev) { const shock = {}, why = []; for (const k of SXK) shock[k] = 0;
  for (const [kind, cnt, u] of ev || []) { const E = SX.ev[kind]; if (!E || !(cnt > 0)) continue; const f = Math.sqrt(Math.min(9, cnt)) * Math.max(.5, Math.min(1.5, u || 1)); for (const k of SXK) if (E[k]) shock[k] += E[k] * f; why.push(kind); }
  /* prices move every few seconds: each small step is sized so that five minutes, an hour and a day swing exactly as much as before */ const Q_ = Math.sqrt(SX.stepS / (SX.tickMin * 60)), V_ = Math.max(.25, Math.min(3, st.v || 1)) * Q_; /* the admins' calm-to-wild setting: bigger or smaller steps, still a fair coin */ const m = z[0] * SX.sm * V_, mv = {}, fx = {}; st.comp = st.comp || {}; st.bud = st.bud || {}; st.n = (st.n || 0) + 1;
  SXK.forEach((k, i) => { const S_ = SX.secs[k], B = (st.bud[k] = (st.bud[k] || []).filter(x => x[0] > st.n - SX.budgetTicks)), used = B.reduce((t, x) => t + (x[1] > 0 ? x[1] : 0), 0), usedN = B.reduce((t, x) => t + (x[1] < 0 ? -x[1] : 0), 0); let sh = Math.max(-SX.clip, Math.min(SX.clip, shock[k]));
    /* events can move a company at most 3% up and 3% down in any 24 hours, however many happen, so causing events yourself can gain only a little */ const BG_ = SX.budget; sh = sh > 0 ? Math.min(sh, Math.max(0, BG_ - used)) : Math.max(sh, -Math.max(0, BG_ - usedN)); fx[k] = sh; if (sh) B.push([st.n, sh]); const c = st.comp[k] || 0, vq = Math.max(.5, Math.min(2.5, (st.vr || {})[k] || 1)) /* calm or stormy spell for this company */, vr = (S_.b * S_.b * SX.sm * SX.sm + S_.s * S_.s * vq * vq) * V_ * V_;
    /* pull: a slow drift toward the company's fair value (set by the server from the state of the world); jump: an earnings report, applied once */
    /* Dec 3: no more '- vr / 2'. That term made the typical (median) price sink a little every step, so prices sat below fair value and dragged fair value down after them. Prices are held near fair value by the pull, so they need no such correction. */ void vr;
    const r = S_.b * m + S_.s * vq * V_ * z[i + 1] + sh - c + Math.max(-.002, Math.min(.002, (st.pull || {})[k] || 0)) + Math.max(-.08, Math.min(.08, (st.jump || {})[k] || 0)); st.comp[k] = c + (sh - c) / SX.compN; st.p[k] = Math.max(1e-6, (st.p[k] || SX.base) * Math.exp(r)); mv[k] = r; });
  return { mv, why, fx }; }
// the index fund is worth the average of the five companies
const sxIndex = p => SXK.reduce((t, k) => t + (p[k] || SX.base), 0) / SXK.length; // a plain average, so the fund is exactly as fair as the companies in it
const sxPrice = (p, k) => k === SX.idx.k ? sxIndex(p) : (p[k] || SX.base);
// REBEL CAMPS: neutral camps that appear on unclaimed land. Any nation can attack one for loot and experience, without a war and
// without angering anyone. A camp's garrison is sized to the attacker (a share of the army its people could support), so a camp is a
// fair fight for a small nation and a large one alike. Lose and you lose troops; win and the camp is gone for everyone.
const CAMP = { max: 12, everyH: 1, near: 2500, lifeH: 48, cdMin: 30, minX: 10, lv: [{ n: 'Rebel outpost', ic: '⛺', f: .1, g: .3, loot: 1.5, xp: 25 }, { n: 'Rebel camp', ic: '🏕', f: .2, g: .55, loot: 3.5, xp: 50 }, { n: 'Rebel stronghold', ic: '🏰', f: .35, g: .85, loot: 8, xp: 100 }, { n: 'Warlord fortress', ic: '⚔️', f: .5, g: .95, loot: 15, xp: 200 }] /* lv 3 (Dec 10): only made by WILD warlords, never spawned */ /* g (Dec 3): a garrison is never more than this share of the army the attacker actually has, so every camp can be beaten by a nation that sends enough of its army */, lossA: .25 /* Dec 8 (owner): halved from .5; a big army was losing 60k to 190k troops per raid */, costF: .5 };
// WAR GAMES: two nations agree to an hour of mock battles. Each mock attack uses the real battle rules against the real defenses, but
// nothing is spent and nobody loses a soldier. Both sides see every result.
const WARGAME = { h: 1, offerH: 12 };
// LEGEND LEVELS: after World Power, every 20,000 XP earns a Legend level and one perk point. Each perk takes at most 3 points and none adds attack strength,
// so working hard makes a nation tougher and smoother to run, never unbeatable. More XP after the perks are full only raises the badge number.
const LEGEND = { from: 100000, per: 20000, max: 3, respecH: 24, perks: {
  logi: { n: 'Logistician', ic: '⏱', per: .03, d: 'operations come off cooldown faster', fmt: v => `−${Math.round(v * 100)}% cooldowns` },
  surv: { n: 'Survivor', ic: '🛠', per: .1, d: 'troops you lose when attacked come back 6 hours later', fmt: v => `${Math.round(v * 100)}% of losses return` },
  quart: { n: 'Quartermaster', ic: '🧾', per: .03, d: 'lower army upkeep', fmt: v => `−${Math.round(v * 100)}% upkeep` },
  dipl: { n: 'Diplomat', ic: '🕊', per: .05, d: 'your attacks add less aggression', fmt: v => `−${Math.round(v * 100)}% aggression` },
  expl: { n: 'Explorer', ic: '🧭', per: .02, d: 'better odds on expedition gambles', fmt: v => `+${Math.round(v * 100)} points on gambles` },
  treas: { n: 'Treasurer', ic: '🏦', per: .01, d: 'more tax revenue', fmt: v => `+${Math.round(v * 100)}% tax` } } };
const legendLvl = n => Math.max(0, Math.floor((((n && n.xp) || 0) - LEGEND.from) / LEGEND.per));
const legendPts = (n, k) => Math.max(0, Math.min(LEGEND.max, ((n && n.lg) || {})[k] || 0));
const legendF = (n, k) => legendPts(n, k) * ((LEGEND.perks[k] || {}).per || 0);
const legendUsed = n => Object.keys(LEGEND.perks).reduce((t, k) => t + legendPts(n, k), 0);
const GRANDC = { rank: 3, failCdH: 12, failAp: 5, pStep: .1, pMax: .9 };
// each failure in a row on the same project adds 10 points to its next chance, up to 90%
const grandP = (n, k) => { const G = GRAND[k]; if (!G) return 0; return Math.min(Math.max(G.p, GRANDC.pMax), G.p + GRANDC.pStep * ((n && n.gpn && n.gpn[k]) || 0)); };
// PRESTIGE UNITS: the most expensive hardware in the world, with heavy upkeep every hour. If the treasury cannot pay, one is scrapped.
const PUNITS = {
  carrier: { n: 'Supercarrier', ic: '🚢', cost: 4e10, steel: 20000, oil: 8000, up: 5e8, max: 3, tech: 160, atk: .05, def: .03, d: '+5% attack and +3% defense each.' },
  sub: { n: 'Nuclear Submarine', ic: '🌊', cost: 2.5e10, steel: 12000, oil: 4000, up: 3e8, max: 3, tech: 140, atk: .03, def: .04, d: '+3% attack and +4% defense each.' },
  bomber: { n: 'Stealth Bomber Wing', ic: '🛩', cost: 1.5e10, steel: 6000, oil: 6000, up: 2e8, max: 3, tech: 120, atk: .05, def: 0, d: '+5% attack each.' },
  armor: { n: 'Armored Division', ic: '🛡', cost: 5e9, steel: 5000, oil: 3000, up: 5e7, max: 3, tech: 40, atk: 0, def: 0, d: 'Unlocks the armored assault. 1 division: +40% strength, 60% of the losses; 2: +60%, 50%; 3: +80%, 40%. Build tanks on the Operations page to carry your troops.' }
};
// running a war costs money every hour: the nation that declared it pays in full, the defender a quarter
const WARCOST = { base: 1e7, troop: 40, ship: 400, air: 500, defender: .25, gdpCap: .002, floor: 1e5 }; // per war per hour; never more than 0.2% of the nation's GDP an hour (about 5% of a day's output), so small and new nations are not ruined by one war
// a huge standing army costs more per soldier: no change up to 200,000 troops, then up to +50% per soldier at 2 million
const ARMYUP = { from: 2e5, to: 2e6, max: .5 };
// SHOW-OFF COSMETICS: no effect on the game, only on how you look to everyone else
const COSMETICS = {
  chat: { n: 'Chat name color', d: 'Your nation\'s name stands out in World Chat and your alliance chat.', items: { gold: { n: 'Gold', cost: 5e9 }, crimson: { n: 'Crimson', cost: 5e9 }, royal: { n: 'Royal purple', cost: 5e9 }, emerald: { n: 'Emerald', cost: 5e9 }, ice: { n: 'Ice blue', cost: 5e9 }, sunset: { n: 'Sunset fade', cost: 2.5e10 }, aurora: { n: 'Aurora shimmer', cost: 7.5e10 }, imperial: { n: 'Imperial gold shimmer', cost: 1.5e11 } } },
  mon: { n: 'Capital monument', d: 'A monument in your capital, shown on the globe and on your nation card.', items: { obelisk: { n: 'Obelisk', ic: '🗿', cost: 1e10 }, arch: { n: 'Triumphal Arch', ic: '🏛', cost: 4e10 }, statue: { n: 'Colossal Statue', ic: '🗽', cost: 1e11 }, tower: { n: 'Sky Tower', ic: '🗼', cost: 2e11 }, palace: { n: 'Golden Palace', ic: '🏰', cost: 5e11 } } },
  frame: { n: 'Flag frame', d: 'A frame around your flag on your nation card.', items: { silver: { n: 'Silver', cost: 5e9 }, gold: { n: 'Gold', cost: 2.5e10 }, diamond: { n: 'Diamond', cost: 1e11 }, inferno: { n: 'Inferno', cost: 2.5e11 } } }
};
// alliances: teams of nations with a shared treasury, a flag, joint projects and daily team goals
const BLOC = { cost: 10e6, rank: 2, max: 4, hqMax: 4, stageH: 3, wall: 120, nameMin: 3, nameMax: 28, inviteH: 72, goalOps: 25, goalDec: 3, coMax: 2, coGrant: .25 };
const BPROJ = {
  market: { n: 'Common Market', d: '+6% tax revenue for every member.', stages: 3, fx: { tax: 1.06 } },
  defense: { n: 'Mutual Defense Network', d: 'Every member\'s provinces defend 8% better.', stages: 3, fx: { def: 1.08 } },
  research: { n: 'Joint Research Institute', d: 'Research costs 12% less for every member.', stages: 3, fx: { research: .88 } },
  devbank: { n: 'Development Bank', d: '+3% GDP for every member.', stages: 4, fx: { gdp: 1.03 } },
  college: { n: 'War College', d: 'Operations earn 15% more XP for every member.', stages: 3, fx: { xp: 1.15 } },
  hq: { n: 'Alliance Headquarters', d: '+3 approval and +3 stability for every member.', stages: 4, fx: { ap: 3, st: 3 } },
  // second wave: longer projects, several built on an earlier one, so an alliance always has something to work toward
  pipeline: { n: 'Shared Energy Grid', d: 'Every member burns 15% less oil.', stages: 4, fx: { oil: .85 } },
  industry: { n: 'Industrial Consortium', d: 'Every member\'s provinces produce 5% more food, oil, steel and goods.', stages: 4, fx: { prod: 1.05 } },
  medical: { n: 'Medical Corps', d: 'Health drifts 8 higher for every member, so populations grow faster.', stages: 3, fx: { health: 8 } },
  jobs: { n: 'Jobs Accord', d: 'Unemployment drifts 1 point lower for every member.', stages: 3, fx: { unemp: -1 } },
  university: { n: 'Alliance University', d: 'Education drifts 8 higher for every member.', stages: 4, req: 'research', fx: { edu: 8 } },
  trade: { n: 'Trade Federation', d: 'Members buy 2% cheaper and sell 2% higher on the market, and trade bonuses count 1 more partner.', stages: 5, req: 'market', fx: { spread: .02, tcap: 1 } },
  civil: { n: 'Civil Service Academy', d: 'Government spending costs 6% less for every member.', stages: 5, req: 'devbank', fx: { spend: .94 } },
  fortress: { n: 'Fortress Line', d: 'Every member\'s provinces defend another 7% better.', stages: 5, req: 'defense', fx: { def: 1.07 } },
  space: { n: 'Joint Space Program', d: 'Research costs another 8% less and operations earn 10% more XP for every member.', stages: 6, req: 'university', fx: { research: .92, xp: 1.1 } },
  wealth: { n: 'Sovereign Wealth Fund', d: '+3% GDP and +3% tax revenue for every member.', stages: 6, req: 'trade', fx: { gdp: 1.03, tax: 1.03 } },
  embassy: { n: 'Grand Embassy', d: '+3 approval and +4 stability for every member.', stages: 5, req: 'hq', fx: { ap: 3, st: 4 } }
};
// world crises: a threat to everyone. Each nation chooses to cooperate (pay into a shared world effort) or exploit (take an instant profit).
// If the world effort is met in time, the threat is averted and the top contributors are rewarded; if not, disaster strikes.
const CRISIS = { diff: { easy: .015, normal: .03, hard: .05 }, minGoal: 2e7, botShare: .45, minGive: 1e5, exploitGdp: .03, exploitAggr: 10 };
const CRISES = {
  pandemic: { n: 'Pandemic Z', ic: '🦠', d: 'A deadly new virus is spreading across every continent. A joint vaccine program can stop it — if the world funds it in time.',
    coop: 'Fund the vaccine program', coopD: 'Pay into the global vaccine fund. If it is fully funded in time, the pandemic is stopped and every contributor is rewarded.',
    exploit: 'Hoard medicine and profit', exploitD: 'Sell scarce medicine at sky-high prices: an instant windfall worth 3% of your GDP, +10 aggression, and the world will remember. If the program fails, your stockpiles protect you from half the losses.',
    win: 'The vaccine program succeeded and the pandemic is over.', lose: 'The vaccine fund fell short. The pandemic swept the world: every nation lost 4% of its population, and GDP is 8% lower for 24 hours.', during: { gdp: .97 } },
  asteroid: { n: 'Asteroid Kessler-7', ic: '☄️', d: 'Astronomers have spotted a city-killer asteroid on a collision course with Earth. Only a joint deflection mission can push it off course.',
    coop: 'Fund the deflection mission', coopD: 'Pay for rockets and engineers. If the mission is fully funded in time, the asteroid is deflected and every contributor is rewarded.',
    exploit: 'Sell doomsday bunkers', exploitD: 'Sell bunkers to the panicking public: an instant windfall worth 3% of your GDP and +10 aggression. If the asteroid hits, your bunkers spare you the impact winter.',
    win: 'The deflection mission worked. Kessler-7 sailed harmlessly past Earth.', lose: 'The mission was never funded. Kessler-7 struck the Earth: the impact zone is devastated and an impact winter cuts GDP 10% for 24 hours for everyone without bunkers.' },
  aliens: { n: 'First Contact', ic: '🛸', d: 'A signal from deep space has been decoded: an alien probe is offering knowledge to a united humanity. It will only share with a world that works together.',
    coop: 'Join the welcome mission', coopD: 'Pay into a joint mission to meet the probe. If it is fully funded in time, every contributor gains a tech level (top contributors gain two).',
    exploit: 'Try to seize the probe alone', exploitD: 'Send a secret team to grab the technology for yourself: a 40% chance of +2 tech levels, otherwise the attempt fails and costs you 2% of your treasury. +10 aggression either way.',
    win: 'The world united and the probe shared its knowledge. Contributors leap ahead in technology.', lose: 'The world could not agree. The probe went silent and left the solar system.' },
  boss: { n: 'The Rising Power', ic: '⚠', d: 'A Rising Power, armed by foreign backers, threatens to overrun the world. Only a coalition of nations can bring it down before the deadline.',
    coop: 'Join the coalition', coopD: 'Fight it or fund the coalition: every battle against the Rising Power and every dollar you pay in counts toward your contribution. If it falls in time, the top contributors are rewarded.',
    exploit: 'Sell arms to the Rising Power', exploitD: 'Profit from the war: an instant windfall worth 3% of your GDP and +10 aggression, but the Rising Power gains 3% more troops from your weapons.',
    win: 'The coalition brought down the Rising Power.', lose: 'The deadline passed and the Rising Power still stands, emboldened.' }
};
// province development: each province can be built up from empty land to a metropolis
const DEV = { boomP: 1 / 240 /* construction boom: chance a minute while an active player waits */, names: ['Undeveloped', 'Farms', 'Industry', 'City', 'Metropolis'], max: 4, mult: [1, 2.5, 6, 14], steel: [0, 100, 300, 800], goods: [0, 50, 200, 600], base: 4e6, gdpPct: .004, cdMin: 15, prod: .3, score: 40, pop: 4e4, gdp: .015 };
// the World Games: every few days nations invest in three contests; the best get medals and prestige
const GAMES = { cats: { sport: { n: 'Athletics', ic: '🏅', d: 'Healthier nations get more out of every dollar.' }, science: { n: 'Science Expo', ic: '🔬', d: 'Every tech level makes your money go further.' }, culture: { n: 'Culture Festival', ic: '🎭', d: 'Better-educated nations shine brighter.' } },
  prestige: [5, 3, 1], ap: [6, 4, 2], xp: [150, 100, 60], minGive: 1e5, botShare: .4 };
// natural disasters hit real provinces; other nations can send relief and earn prestige
const DISASTER = { quake: { n: 'Earthquake', ic: '🏚️', col: '#ffcf8a', scale: 'magnitude' }, storm: { n: 'Hurricane', ic: '🌀', col: '#8fd0ff', scale: 'category' }, fire: { n: 'Wildfire', ic: '🔥', col: '#ff9a4a', scale: 'category' }, flood: { n: 'Flood', ic: '🌊', col: '#6fb6ff', scale: 'category' },
  volcano: { n: 'Volcanic eruption', ic: '🌋', col: '#ff6a3a', scale: 'VEI' }, tsunami: { n: 'Tsunami', ic: '🌊', col: '#7fe0ff', scale: 'category' }, blizzard: { n: 'Blizzard', ic: '🌨️', col: '#dfeaff', scale: 'category' }, tornado: { n: 'Tornado', ic: '🌪️', col: '#c2c9d6', scale: 'EF' }, drought: { n: 'Drought', ic: '☀️', col: '#ffd36a', scale: 'category' },
  catW: [.3, .3, .2, .13, .07], respH: 3, h: 12, pop: .04, st: 5, needPct: .02, needMin: 5e5, minGive: 1e5 }; // relief needed: 2% of the nation's GDP, at least $500,000 (it was $5M, far too much for a new nation)
// neglect: unstable empires risk outlying provinces declaring independence and becoming small AI nations
const REBEL = { st: 35, minProv: 5, p: .0012, spyP: .004, maxNations: 6 };
// a developed province is more loyal: each development level cuts its chance of breaking away by 15%, to at most 60% at Metropolis.
// It never becomes immune, and newly conquered land (which depends on garrisons) and overstretched empires keep their own rules.
const LOYAL = { per: .15, max: .6, outKm: 1500, outF: .5 };
// moving the capital: a huge national undertaking (new ministries, relocating the Golden Dome, moving the government). Once every 72 hours at most.
const CAPMOVE = { gdpPct: .125, min: 6e7, steel: 1500, goods: 1000, oil: 750, domeX: 0, st: 25, ap: 12, morale: 15, cdH: 72, fortH: 12, holdH: 24, rank: 2, weakH: 24, weak: { tax: .8, def: .85, gdp: .95 } };
// nuclear accidents: any nation with a nuclear program risks a Chernobyl. Rare, random, and nothing can prevent it.
const NUKEACC = { perDay: 1 / 25, warheadX: 1.5, gapD: 7, h: 48, pop: .05, food: .4, steel: .2, goods: .2, oil: .1, cashPct: .02, st: 10, ap: 8, health: 10, crops: .7 };
// giving up nuclear weapons: the world (and your own people) celebrate. No new program for 7 days afterwards.
const DISARM = { ap: 12, st: 6, aggr: 20, warheadAp: 6, boost: { ap: 6, st: 4, h: 48 }, worldAp: 2, xp: 100, refund: .2, banD: 7 };
const EXPEDS = {
  caves: { n: 'Cave survey', ic: '🔦', d: 'A quick look underground: crystals and old stores, or a rockfall. Short and cheap.', h: 1, cost: { cash: 8e4, food: 40, oil: 10 }, cx: 1, res: 'goods', share: .3,
    boom: 'a rockfall sealed the passage', leg: ['Crystal cathedral', 'a cavern the size of a cathedral, walled in gemstones'], arts: ['Lantern of the First Miner', 'Blind Fish Fossil'],
    ev: [['A side passage drops away into the dark.', 'Rope down', 'Stay on the main gallery'], ['Water is rising in the lower chamber.', 'Grab the samples first', 'Climb out now']] },
  ruins: { n: 'Ancient ruins dig', ic: '🏺', d: 'Dig up a buried city: coins, relics and tomb gold, or a collapse.', h: 2, cost: { cash: 1.6e5, food: 80, oil: 20 }, cx: 2, res: 'cash', share: 0,
    boom: 'the trench walls caved in on the dig', leg: ['Royal tomb', 'an untouched royal tomb, still sealed'], arts: ['Sceptre of the Forgotten Queen', 'Tablet of the First Law'],
    ev: [['The diggers reach a sealed chamber with a cracked roof.', 'Open it', 'Shore it up first'], ['Looters were seen near the site last night.', 'Dig through the night', 'Post guards and wait']] },
  mountains: { n: 'Mountain survey', ic: '⛰', d: 'Steel deposits and rare minerals — or an avalanche.', h: 3, cost: { cash: 2.5e5, food: 120, oil: 60 }, cx: 3, res: 'steel', share: .3,
    boom: 'an avalanche buried the camp', leg: ['Mother lode', 'a mountain of pure iron ore'], arts: ['Crystal Skull of the Peaks', 'Dwarf-King\'s Hammer'],
    ev: [['A glittering seam sits behind an unstable ice shelf.', 'Dig in', 'Mark it and move on'], ['A storm is rolling in over the pass.', 'Push through the storm', 'Wait it out']] },
  desert: { n: 'Desert prospecting', ic: '🏜', d: 'Oil fields under the sand — or a sandstorm.', h: 3, cost: { cash: 2.5e5, food: 150, oil: 40 }, cx: 3, res: 'oil', share: .3,
    boom: 'a sandstorm swallowed the caravan', leg: ['Gusher', 'an oil field that shot a column of crude into the sky'], arts: ['Sun Disc of the Pharaohs', 'Caravan Master\'s Astrolabe'],
    ev: [['The drillers hit a pressure pocket: a bigger well, or a blowout.', 'Drill deeper', 'Cap it'], ['A shortcut runs straight through bandit country.', 'Take the shortcut', 'Go the long way round']] },
  jungle: { n: 'Jungle expedition', ic: '🌴', d: 'Lost cities, artifacts and exotic goods — and real dangers.', h: 5, cost: { cash: 4e5, food: 250, oil: 80 }, cx: 5, res: 'goods', share: .3,
    boom: 'fever and flash floods wiped out the team', leg: ['Lost city of gold', 'a lost city with streets of gold'], arts: ['Jade Mask of the Serpent King', 'Golden Idol'],
    ev: [['The team found a sealed temple door covered in warnings.', 'Break the seal', 'Leave it sealed'], ['A local guide offers a fast path through the swamp.', 'Follow the guide', 'Stick to the map']] },
  ocean: { n: 'Deep-sea expedition', ic: '⚓', d: 'Sunken treasure. Needs a coastal province.', h: 6, cost: { cash: 6e5, food: 150, oil: 200 }, cx: 6, res: 'cash', share: 0, coast: true,
    boom: 'a storm sank the salvage ship', leg: ['Treasure galleon', 'a treasure galleon packed with gold'], arts: ['Trident of the Deep', 'Pirate King\'s Compass'],
    ev: [['Sonar picks up a second wreck in deeper, colder water.', 'Dive deeper', 'Stick to the first wreck'], ['A rival salvage ship is racing you to the wreck.', 'Race them', 'Back off']] },
  arctic: { n: 'Arctic research station', ic: '🧊', d: 'Research samples and a real chance of a scientific breakthrough.', h: 8, cost: { cash: 8e5, food: 300, oil: 250 }, cx: 8, res: 'tech', share: .3,
    boom: 'the ice shelf collapsed under the station', leg: ['Frozen discovery', 'an ancient lab frozen in the ice'], arts: ['Meteorite Core', 'Mammoth Ivory Codex'],
    ev: [['A strange signal is coming from deep under the ice.', 'Drill down to it', 'Log it and stay safe'], ['A whiteout is coming, with a week of work still to do.', 'Keep working', 'Shelter in the station']] },
  volcano: { n: 'Volcano descent', ic: '🌋', d: 'Rare metals from inside a live crater, or an eruption.', h: 10, cost: { cash: 1.2e6, food: 350, oil: 300 }, cx: 12, res: 'steel', share: .3,
    boom: 'the crater erupted with the team inside', leg: ['Heart of the mountain', 'a vein of rare metals as wide as a road'], arts: ['Obsidian Crown', 'Ever-Warm Stone'],
    ev: [['The lava lake is dropping, exposing a glittering ledge.', 'Go down to the ledge', 'Sample from the rim'], ['The ground has started to tremble.', 'Finish the drilling', 'Pull back to the ridge']] },
  abyss: { n: 'Abyssal trench dive', ic: '🦑', d: 'The deepest place on Earth: a lost treasure fleet, and crushing pressure. Needs a coastal province.', h: 15, cost: { cash: 1.8e6, food: 300, oil: 600 }, cx: 18, res: 'cash', share: 0, coast: true,
    boom: 'the submersible imploded in the trench', leg: ['The drowned fleet', 'an entire treasure fleet lying on the sea floor'], arts: ['Pearl of the Abyss', 'Bell of the Drowned Flagship'],
    ev: [['The hull is creaking, and the wreck is another 400 metres down.', 'Keep descending', 'Hold this depth'], ['Something very large is circling the lights.', 'Carry on with the salvage', 'Surface now']] },
  orbit: { n: 'Orbital salvage mission', ic: '🛰', d: 'Launch a crew to strip a dead space station: priceless technology, at an enormous price.', h: 24, cost: { cash: 3e6, food: 400, oil: 1200 }, cx: 30, res: 'tech', share: .3,
    boom: 'the capsule was lost on re-entry', leg: ['The black box', 'a sealed research module with decades of lost experiments'], arts: ['Fragment of the First Satellite', 'Star-Chart of the Lost Crew'],
    ev: [['A debris field lies between the capsule and the best module.', 'Fly through it', 'Take the long orbit round'], ['Fuel is low, and one more module is in reach.', 'Go for the module', 'Start the burn home']] }
};
// how bold the expedition is: careful = small steady gains, daring = big wins and big losses. All three pay back more than they cost on average.
const EXRISK = {
  careful: { n: 'Careful', d: .04, e: .14, m: .9, leg: .5, tr: .005, team: 100, xp: 15, tech: .08 },
  standard: { n: 'Standard', d: .09, e: .16, m: 1.05, leg: 1, tr: .01, team: 250, xp: 25, tech: .14 },
  daring: { n: 'Daring', d: .2, e: .15, m: 1.24, leg: 2, tr: .03, team: 600, xp: 40, tech: .22 }
};
// EXPEDITION TREKS: every trip crosses its own map with three stops. At each stop the team meets one situation drawn from this
// database (plus any the admins add), so two trips are never the same. Entry: [icon, situation, bold order, careful order,
// what happens if the bold order pays off, if it backfires, if they play it safe, optional [paid order, what it buys]].
// {c} is a crew member's name and {n} a small number.
const EXSCN = {
  mountains: [
    ['⛏', 'A glittering seam of ore runs behind an unstable ice shelf.', 'Dig it out', 'Mark it and move on', 'The shelf held. The team hauled out sacks of high-grade ore.', 'The shelf came down on the diggings. {n} of the crew are hurt and the seam is buried.', 'They mapped the seam for another year and kept climbing.'],
    ['🌨', 'A storm is rolling in over the pass, hours ahead of the forecast.', 'Push through the storm', 'Wait it out', 'They crossed blind and came out a full day ahead of schedule.', 'The storm caught them on the open ridge. Tents and a sledge of gear went over the edge.', 'They sat out the storm in a rock shelter, cold but whole.', ['Hire the hut keeper as a guide', 'The hut keeper led them down an old herders\' path, out of the wind.']],
    ['🪢', 'The only bridge over the gorge is an old rope span with rotten planks.', 'Cross it loaded', 'Climb down and around', 'The bridge groaned but held, and saved two days of climbing.', 'A plank gave way under the pack mules. Half the supplies are at the bottom of the gorge.', 'The long way cost a day, and every crate made it.'],
    ['🕳', '{c} found a cave mouth breathing warm air. The instruments read heavy metal inside.', 'Send a team in', 'Seal it and log it', 'The cave opened into a chamber studded with ore. A rich side find.', 'Bad air. The cave team had to be dragged out, and the survey lost two days.', 'They logged the cave for the geologists back home.'],
    ['🐐', 'A herder offers to sell the team {n} sure-footed pack goats, at a steep price in supplies.', 'Trade for the goats', 'Keep the supplies', 'The goats carried double loads over ground the mules refused.', 'Two goats bolted with their packs on the first night. A bad trade.', 'They kept their stores and carried the loads themselves.'],
    ['🧨', 'A rockfall blocks the main trail. The demolition kit could clear it, or bring down more.', 'Blast it clear', 'Find another route', 'One clean charge. The trail is open and the rubble showed fresh ore.', 'The blast shook loose the whole slope. The trail is gone and the team is shaken.', 'They backtracked to a goat path and carried on, slower.'],
    ['📡', 'The radio picks up a weak distress call from another survey team higher up.', 'Climb to help them', 'Radio it in and continue', 'They found the lost team alive, and were handed their survey maps in thanks.', 'The rescue climb went badly in the dark. Frostbite and lost time, and no one was there.', 'They relayed the call to the valley and kept to the plan.'],
    ['🧊', 'The glacier is the short way across, but the snow bridges look thin this late in the season.', 'Rope up and cross', 'Go around the moraine', 'They crossed at dawn while the ice was hard. Hours saved.', 'A snow bridge collapsed. {c} was pulled out of a crevasse, and the heavy drill was not.', 'The moraine was slow, loose and safe.'],
    ['🏚', 'An abandoned mining camp sits in the next valley, shafts still open.', 'Explore the old shafts', 'Take the camp stores only', 'The old miners quit a vein too early. The team picked it clean.', 'A shaft timber snapped. The team got out, bruised, with nothing to show.', 'They took a few useful tools from the huts and moved on.'],
    ['🦅', 'A shortcut along a knife-edge ridge would save a day. The wind is picking up.', 'Take the ridge', 'Stay on the valley trail', 'The wind dropped at noon and the ridge walk was a gift.', 'A gust took a mule and its load off the ridge. Everyone is rattled.', 'The valley trail was long and dull, which is how they like it.'],
    ['🩺', '{c} is showing altitude sickness, and the richest ground is another 600 metres up.', 'Keep climbing', 'Drop down a camp', 'The crew acclimatised overnight and reached the high ground strong.', 'It got worse. The whole team had to carry {c} down, losing days.', 'A night lower down set everyone right.', ['Break out the oxygen reserve', 'The bottled oxygen kept the whole team sharp at altitude.']],
    ['🪨', 'Core samples say the best ore lies under a slope the locals call the Widowmaker.', 'Drill the slope', 'Drill the safe bench', 'The slope stayed quiet and the cores are the best of the trip.', 'The drilling set off a slide. The rig is wrecked and the crew ran for it.', 'The bench gave ordinary cores and no surprises.'],
    ['🌫', 'Thick cloud has swallowed the trail markers. The compass spins near the iron cliffs.', 'Navigate by instinct', 'Camp until it clears', '{c} has a nose for it. They walked straight onto the next marker.', 'They walked in a circle for six hours and burned a day of fuel.', 'The cloud lifted by morning.'],
    ['🔥', 'Fuel is running low. An old survey cache is marked on the map, well off the route.', 'Detour to the cache', 'Ration and press on', 'The cache was intact: fuel, food, and a forgotten sample case.', 'The cache had been looted years ago. A day wasted for an empty drum.', 'Cold meals and short stoves, but the schedule held.'],
    ['🐻', 'Fresh bear tracks circle the food tent, and the crew wants to move camp tonight.', 'Stay and guard the stores', 'Move camp in the dark', 'A few flares kept the bear off. The camp and its stores stayed put.', 'The bear came back at 3 a.m. and tore the food tent apart.', 'They moved in the dark, lost some sleep, kept the food.'],
    ['⚒', 'A local prospector offers to show a hidden vein, for a share and no questions.', 'Take the deal', 'Decline politely', 'The vein was real, and worth far more than his share.', 'He led them up a dry gully and vanished with a mule in the night.', 'They thanked him and trusted their own maps.'],
    ['🌋', 'Hot springs steam on the far slope. Minerals crust the rocks, and the ground rings hollow.', 'Sample the vents', 'Keep a safe distance', 'The vent crusts assayed rich in rare minerals.', 'The crust broke under {c}. Scalds, and the sampling kit is gone.', 'They took photographs and a wide berth.'],
    ['🚁', 'A chartered helicopter could lift the samples out now, but the weather window is closing.', 'Fly the samples out', 'Carry them down', 'The pilot threaded the weather. The samples are already at the lab.', 'The helicopter turned back and dropped a sling load on the way.', 'The samples came down the slow way, on backs and mules.', ['Pay for a second flight slot', 'A backup slot the next morning got every sample out safely.']],
  ],
  desert: [
    ['🛢', 'The drillers hit a pressure pocket: a bigger well, or a blowout.', 'Drill deeper', 'Cap it', 'The well came in strong. Crude is flowing at twice the estimate.', 'Blowout. The rig is slick with oil, a pump is wrecked and the crew is lucky.', 'They capped the well clean and logged a modest find.'],
    ['🏜', 'A shortcut runs straight through bandit country.', 'Take the shortcut', 'Go the long way round', 'Not a soul on the road. They saved two days of water.', 'Riders stopped the convoy and took {n} trucks of supplies as a toll.', 'The long road was hot, slow and uneventful.', ['Hire an escort from the fort', 'The fort\'s riders saw the convoy through without a shot.']],
    ['🌪', 'A wall of sand is rising in the south, and the survey line is only half done.', 'Finish the line', 'Dig in now', 'They finished the line with minutes to spare. The data is complete.', 'The storm hit mid-survey. Instruments sandblasted, a truck buried to its roof.', 'They dug in early and lost only the afternoon.'],
    ['💧', 'The water trucks are at one third. A well is marked on an old map, a day off the route.', 'Trust the old map', 'Turn for the known oasis', 'The well was sweet and deep. Tanks full, and a new route charted.', 'The well was a dry hole full of bones. They limped on at half rations.', 'The oasis was crowded and costly, and wet.'],
    ['🏺', 'The wind has uncovered the top of a buried wall, with carvings no one on the team can read.', 'Dig it out', 'Photograph and rebury it', 'Under the wall: sealed jars, and a merchant\'s strongbox still full.', 'The trench collapsed on the diggers. Two days lost and nothing below but sand.', 'They took pictures and coordinates for the museum.'],
    ['🐪', 'A caravan master offers {n} camels and a guide who knows a seep where oil stands on the ground.', 'Follow his guide', 'Stick to the survey grid', 'The seep was real. The geologists have not stopped grinning.', 'The guide walked them in circles and the camels ate the rations.', 'The grid gave steady, ordinary results.'],
    ['🔧', 'The lead truck\'s axle is cracked. It carries the drilling tower.', 'Drive on carefully', 'Stop and weld it', 'The axle held all the way to the drill site.', 'It snapped in soft sand. The tower went over and bent a mast section.', 'A day under the truck with the welder, and it rolled again.'],
    ['🌡', 'It is the hottest week in years. Working at noon would finish the job before the stores run out.', 'Work through the heat', 'Work nights only', 'The crew toughed it out and finished days early.', 'Heatstroke took down {n} of the crew, and work stopped altogether.', 'Night shifts were slower, and nobody collapsed.'],
    ['🦂', 'The best campsite for miles is a rocky hollow, and the rocks are crawling with scorpions.', 'Camp in the hollow', 'Camp on the open flat', 'They shook out their boots and slept out of the wind.', '{c} was stung twice. The medic is rationing antivenom.', 'The flat was windy and gritty and free of stings.'],
    ['🛰', 'Satellite data shows a promising dome structure, 80 kilometres past the planned turning point.', 'Extend the expedition', 'Turn back on schedule', 'The dome is the best prospect anyone has seen in years.', 'It was a salt dome, dry as dust, and the fuel reserve is gone.', 'They turned on schedule with fuel to spare.'],
    ['⛽', 'A lone trader will sell fuel at triple price, or tell the team where a wrecked tanker lies.', 'Go find the tanker', 'Pay nothing, press on', 'The tanker was half full. Free fuel for the whole trip.', 'The tanker was a burnt shell, and the detour cost more than he asked.', 'They kept their heading and watched the gauges.', ['Buy his fuel', 'Costly, but the tanks are full and the trip is safe.']],
    ['🏴', 'Tribal riders block the track. Their elder wants the team to share a meal, or leave by sundown.', 'Accept and talk', 'Leave by sundown', 'The elder showed them a place where the sand burns. An oil seep.', 'An insult at the meal, no one knows what. The riders took the spare tyres.', 'They withdrew politely and re-routed.'],
    ['🧭', 'The dunes ahead have shifted and the marked track is gone. The straight line crosses soft sand.', 'Charge the dunes', 'Scout a new track', 'The trucks floated over on low tyres. Straight through.', 'Three trucks bogged to the axles. A day of digging in the sun.', 'The scouts found firm ground by evening.'],
    ['🕯', 'A dry cistern holds a sealed stone door. {c} swears there is air moving behind it.', 'Open the door', 'Leave it sealed', 'Behind the door: a storeroom of trade goods, dry and perfect.', 'The door opened onto a pit. {c} fell and broke a leg.', 'They left the door for the archaeologists.'],
    ['🚛', 'A rival company\'s crew is drilling just over the dune. They have not seen the team yet.', 'Race to file the claim', 'Survey quietly and leave', 'The claim was filed first. The whole field is theirs.', 'The rivals noticed. Slashed tyres in the night, and the claim is in dispute.', 'They finished the survey unseen.'],
    ['🌙', 'Cool nights make for fast driving, but the track runs along a cliff edge.', 'Drive through the night', 'Drive by day only', 'A full moon and a good road. They gained a whole day.', 'A truck went off the track in the dark. Everyone lived. The cargo did not.', 'Slower by day, and they saw every bend coming.'],
    ['🧪', 'Gas is seeping at the drill site. Enough to mean a big field, or a spark away from a fire.', 'Keep the rig running', 'Vent and wait', 'They drilled through the gas cap into a deep reservoir.', 'A flash fire swept the rig floor. Burns, and a week of repairs.', 'They vented for a day and resumed with clean air.'],
    ['🐎', 'A flash flood filled the wadi overnight. The far bank is the only way forward.', 'Ford it now', 'Wait for it to drop', 'The lead driver found the gravel bar. All trucks across.', 'The current took the supply truck sideways and rolled it.', 'By noon the wadi was a trickle again.'],
  ],
  jungle: [
    ['🚪', 'The team found a sealed temple door covered in warnings.', 'Break the seal', 'Leave it sealed', 'Inside: jade, gold leaf and shelves of carved offerings.', 'The warnings were about the ceiling. It fell, and {n} of the crew are hurt.', 'They sketched the carvings and left the door alone.'],
    ['🛶', 'A local guide offers a fast path through the swamp.', 'Follow the guide', 'Stick to the map', 'The guide knew every channel. They cut three days from the trek.', 'The guide vanished at dusk. The team spent the night waist-deep and lost a canoe.', 'The mapped trail was long and it stayed where the map said.', ['Pay the village for two guides', 'Two guides, one honest. They came through dry and early.']],
    ['🌧', 'The river is rising fast. The crossing will be impossible by morning.', 'Cross tonight', 'Camp on high ground', 'They crossed by torchlight, soaked and laughing.', 'A raft flipped mid-river. The trade goods are somewhere downstream.', 'They watched the flood go by from the ridge.'],
    ['🐍', 'A huge constrictor has taken up residence in the only dry cave for shelter.', 'Drive it out', 'Sleep in the rain', 'The snake left without argument. A dry night at last.', 'It did not leave without argument. {c} has cracked ribs.', 'A wet, sleepless night under tarps.'],
    ['🗿', 'Stone heads line an overgrown road that is not on any map. It leads away from the route.', 'Follow the old road', 'Hold the planned course', 'The road ended at a plaza no outsider has seen. A wealth of finds.', 'The road ended at a sinkhole, and the way back took two days.', 'They noted the road and stayed on course.'],
    ['🩹', 'Fever is spreading through camp. Resting means missing the dry-season window.', 'March on through it', 'Rest three days', 'The fever broke on the march. The window held.', 'Half the team is now too sick to walk. Days lost and medicine gone.', 'Three days in hammocks put everyone back on their feet.', ['Send runners for medicine', 'Fresh medicine came upriver in time, and no days were lost.']],
    ['🦜', 'A river trader will swap rare spices and dyes for the team\'s spare tools.', 'Make the trade', 'Keep the tools', 'The spices are worth ten times the tools back home.', 'The bundles were packed with leaves. The tools are gone.', 'They kept their machetes and their doubts.'],
    ['🕸', 'The trail vanishes into a ravine thick with vines. A rope traverse would save a long detour.', 'Rig the traverse', 'Take the detour', 'The ropes held and the crates swung over one by one.', 'An anchor tree was rotten. A crate of finds and {c}\'s collarbone broke.', 'The detour was a day of mud and leeches.'],
    ['🐒', 'Something keeps raiding the stores at night. The crew wants to set traps and wait up.', 'Stay and trap it', 'Break camp at dawn', 'Monkeys, and their den was full of shiny things, some very old.', 'Whatever it was got past the traps, and took the salt and the quinine.', 'They moved on and the raids stopped.'],
    ['🌋', 'A waterfall hides a cave mouth. Villagers say the old kings threw offerings inside.', 'Dive for the offerings', 'Record the legend', 'The pool behind the falls glittered. They filled two sacks.', 'The current pinned a diver under the falls. A near thing, and nothing found.', 'They wrote down the legend and bought the village dinner.'],
    ['🪓', 'Loggers working illegally offer to carry the team\'s cargo downriver on their barge, no questions.', 'Ride with the loggers', 'Carry it overland', 'A fast, easy ride, and the loggers were good company.', 'A patrol stopped the barge. Fines, delays and awkward questions.', 'Overland it was, one crate at a time.'],
    ['🧉', 'The village healer offers a bitter drink that "opens the forest". The crew is curious.', 'Drink with the healer', 'Decline with thanks', 'Whatever it was, the healer then showed them a hidden orchard of rare plants.', 'The whole team was sick for a day and a half.', 'The healer shrugged, and they parted friends.'],
    ['🏛', 'A stairway descends under the roots of a giant tree. The air below is cold.', 'Go down', 'Mark it for a later trip', 'A burial chamber, untouched, with goods laid out as the day it was sealed.', 'The stairs were a trap for water. The lower chamber flooded as they fled.', 'They chalked a mark on the tree and moved on.'],
    ['🐆', 'Fresh jaguar kills lie along the trail ahead. The porters refuse to go on without a hunt.', 'Push on regardless', 'Hold while trackers scout', 'They marched loud and close. The cat kept away.', 'Four porters walked out in the night with their packs.', 'The trackers found the cat had moved off east.'],
    ['⛈', 'Lightning has set the canopy smouldering upwind. The treasure site is beyond it.', 'Go through before it spreads', 'Circle behind the burn', 'They got through ahead of the fire, and the burn cleared the undergrowth for the dig.', 'The wind turned. They ran, and left the dig tools behind.', 'The long circle kept the smoke at their backs.'],
    ['📜', '{c} bought a bark map from a hunter. It marks a "house of the sun" two valleys over.', 'Trust the bark map', 'Trust the survey', 'The house of the sun was a gold-faced shrine. A wonderful find.', 'Two valleys over was a swamp. The hunter is laughing somewhere.', 'The survey points gave what surveys give.'],
    ['🛖', 'A rope bridge leads to a village that has never traded with outsiders.', 'Cross and make contact', 'Leave gifts and pass by', 'The village traded carvings and resins for salt. Everyone gained.', 'The welcome was arrows. They retreated with one wounded.', 'They left gifts at the bridge and went their way.'],
    ['🪲', 'A collector\'s dream: beetles and orchids no one has named, deep in a flooded forest.', 'Wade in and collect', 'Stay on the trail', 'Crates of specimens. Museums will bid for these.', 'Leeches, infections, and a ruined pair of radios.', 'They photographed what they could reach from the bank.'],
  ],
  ocean: [
    ['⚓', 'Sonar picks up a second wreck in deeper, colder water.', 'Dive deeper', 'Stick to the first wreck', 'The deep wreck was the treasure ship itself. Chests on the first dive.', 'A diver came up too fast from the deep. The chamber is in use and diving has stopped.', 'They worked the first wreck steadily.'],
    ['🏴‍☠️', 'A rival salvage ship is racing you to the wreck.', 'Race them', 'Back off', 'First on site, first to file. The rivals turned away.', 'The race ended with fouled anchors and a cut cable. Gear lost on the seabed.', 'They let the rivals go and worked a different mark.', ['Buy the rivals off', 'A share of the fee and the rivals sailed home. The site is theirs alone.']],
    ['🌊', 'A storm front is three hours out. The best dive window of the trip is right now.', 'Dive now', 'Secure the ship', 'Calm before the storm. The divers brought up the richest haul yet.', 'The storm arrived early. A launch was lost and a diver barely recovered.', 'Hatches down. They rode it out and lost a day.'],
    ['🦈', 'Sharks are circling the dive site, drawn by something below.', 'Dive in cages', 'Wait them out', 'The sharks were feeding beside an open strongroom. The cages came up heavy.', 'A cage cable was bitten through. The divers surfaced shaken and empty-handed.', 'By the next tide the sharks had moved on.'],
    ['🗺', 'A fisherman sells the team a chart with a wreck marked inside a reef maze.', 'Thread the reef', 'Stay in open water', 'The chart was true. An untouched wreck in clear, shallow water.', 'The hull scraped coral. The pumps are running and the bow is patched.', 'They kept deep water under the keel.'],
    ['🧜', 'The winch is bringing up a sealed iron chest, and the cable is fraying.', 'Keep hauling', 'Lower it and re-rig', 'The cable held to the last strand. The chest is on deck.', 'The cable parted. The chest is back on the bottom, deeper than before.', 'They re-rigged with fresh cable and lifted it the next day.'],
    ['🛟', 'A fishing boat is in trouble on the horizon, in the opposite direction from the wreck.', 'Go to their aid', 'Radio the coast guard', 'They towed the boat in. The grateful skipper knew exactly where the galleon lies.', 'The tow line fouled the propeller. A day adrift for everyone.', 'The coast guard took the call. They held course.'],
    ['🌫', 'Fog has closed in over the shoals. The wreck is close, and the tide is right.', 'Creep in by sonar', 'Anchor until it lifts', 'Sonar guided them onto the mark. They were diving while the rivals sat blind.', 'They ran onto a sandbar and waited six hours for the tide.', 'The fog burned off at noon.'],
    ['⚙', 'The compressor is failing. There is air for {n} more dives if nothing goes wrong.', 'Use every dive', 'Sail for repairs', 'Every dive counted. The last one found the purser\'s cabin.', 'The compressor died mid-dive. An emergency ascent and a shaken crew.', 'They sailed in, repaired, and lost two days on site.', ['Fly in a new compressor', 'A seaplane delivered the part. Diving never stopped.']],
    ['🐙', 'Something large has made its home in the wreck\'s hold, where the cargo should be.', 'Send divers in', 'Work the outer decks', 'A giant octopus, and shy. Behind it, the cargo was intact.', 'It was not shy. A diver lost a camera and nearly an arm.', 'The outer decks gave up coins and fittings.'],
    ['🔦', 'The wreck\'s lower deck has collapsed. A gap just wide enough for a diver leads inside.', 'Squeeze through', 'Cut a proper opening', 'Through the gap lay the strongroom, door hanging open.', 'The gap shifted. A diver was trapped for an hour. No more dives today.', 'A day of cutting, and a safe way in.'],
    ['🚢', 'A naval patrol hails the ship and asks for papers. The permit is for the next bay over.', 'Bluff it out', 'Withdraw to permitted waters', 'A confident salute and a cup of coffee. The patrol sailed on.', 'A fine, a boarding party, and the day\'s finds impounded.', 'They moved one bay over and started again.'],
    ['💎', 'A diver surfaces with a fistful of emeralds and a warning: the wreck is sliding toward a trench.', 'Strip it before it goes', 'Take what is loose', 'They worked like demons. The hold was empty an hour before it slid.', 'It slid early. Two divers rode the hull down ten metres before they got free.', 'They took the loose stones and watched it go.'],
    ['🧭', 'The old logbook gives two positions for the wreck. One is a full day further out.', 'Search the far position', 'Search the near one', 'The far position was right, and the wreck is untouched.', 'Empty sea at the far mark, and a day of fuel burned.', 'The near site held scattered wreckage and a few finds.'],
    ['🪸', 'Coral has grown over the cargo. Explosives would open it in a minute.', 'Blast the coral', 'Chip it by hand', 'A neat charge. The cargo spilled out like a broken jar.', 'The blast scattered the cargo across the reef and brought the patrol boat.', 'Slow chisel work, and nothing lost.'],
    ['🌀', 'The current over the wreck is ripping. Slack water lasts only twenty minutes.', 'Dive in the current', 'Dive only at slack', 'Strong swimmers, strong lines. They worked double shifts.', 'The current swept a diver off the wreck. Found, hours later, a mile away.', 'Twenty minutes at a time, they got it done.'],
    ['📻', 'A coded radio message offers to sell the true location of the flagship, payment up front in fuel.', 'Meet the seller', 'Ignore it', 'The seller was an old salvor. His mark was exact.', 'A set-up. They were relieved of the fuel and left drifting.', 'They left the mystery on the airwaves.'],
    ['🐋', 'Whales are passing through the site. The noise of the winches could drive them into the nets.', 'Keep working', 'Stop until they pass', 'The pod swam through without a care. No time lost.', 'A whale fouled the down-line and dragged the dive stage away.', 'A quiet afternoon watching whales.'],
  ],
  arctic: [
    ['📶', 'A strange signal is coming from deep under the ice.', 'Drill down to it', 'Log it and stay safe', 'The drill broke into a sealed cavity. The samples are unlike anything on record.', 'The borehole flooded and froze. The drill string is lost in the ice.', 'They logged the signal for the next season.'],
    ['❄', 'A whiteout is coming, with a week of work still to do.', 'Keep working', 'Shelter in the station', 'They ran guide ropes and finished the week\'s work in the blow.', '{c} lost the rope for an hour. Frostbite, and work stopped.', 'They sat out the whiteout playing cards.', ['Fly in extra shelters', 'Heated shelters over the dig let work go on in safety.']],
    ['🧊', 'The shortest route to the core site crosses sea ice that groaned all night.', 'Cross the sea ice', 'Follow the shore', 'The ice held, and the sledges flew.', 'A lead opened under the second sledge. The team is safe. The cores are not.', 'The shore route was rough and solid.'],
    ['🐻‍❄️', 'A polar bear and cub have settled between the camp and the dig.', 'Scare them off', 'Wait for them to leave', 'Flares and engine noise. The bears ambled off north.', 'The bear charged the snowmobile. Wrecked machine, terrified driver.', 'After a day the bears wandered away.'],
    ['🕳', 'A crevasse has exposed blue ice thousands of years old, forty metres down.', 'Rope down for samples', 'Sample the surface', 'Ancient ice with trapped air. The lab will be busy for years.', 'An ice screw pulled. {c} fell, and came up with a broken wrist and no samples.', 'Surface cores are ordinary, and they have them.'],
    ['⛽', 'The generator is drinking fuel. The resupply flight is delayed a week.', 'Run the lab regardless', 'Shut the lab to save heat', 'The fuel lasted to the hour. No data lost.', 'The fuel ran out early. Two days of real cold and frozen samples.', 'They kept warm and paused the science.'],
    ['🦴', 'A tusk is sticking out of a thawing riverbank. More bones lie behind it.', 'Excavate the bank', 'Photograph and move on', 'A whole mammoth, hair and all. A discovery for the textbooks.', 'The bank slumped into the river and took the dig, and the pump, with it.', 'They took pictures and a GPS fix.'],
    ['🌌', 'Instruments go wild during an aurora. A rare chance for readings, outside, at minus forty.', 'Take readings all night', 'Stay inside', 'A full night of data nobody has captured before.', 'The cold killed two instruments, and {c} has frostbitten hands.', 'They watched the lights through the window.'],
    ['🚜', 'The tractor train has reached a field of hidden crevasses. Probing a route would take two days.', 'Drive on, roped together', 'Probe the route', 'The lead driver read the snow perfectly. Two days gained.', 'The fuel sledge broke through and hangs in a crevasse.', 'Two slow days with probes, and a safe road.'],
    ['🧫', 'Meltwater from the deep core is alive with something. Protocol says seal it and stop.', 'Culture it on site', 'Seal it for the mainland', 'A living organism from under the ice. A real breakthrough.', 'Contamination. The sample is ruined and the lab is in quarantine.', 'The sealed sample waits for a proper lab.'],
    ['🛩', 'The supply plane can land now on a short strip, or wait days for the long one to be cleared.', 'Bring it in now', 'Clear the long strip', 'A perfect short landing. Fresh food and spare parts.', 'The plane ran off the end of the strip. Bent propeller, stranded pilot.', 'Two days of shovelling, and a textbook landing.'],
    ['🏚', 'An abandoned station from the 1950s stands on the ridge, door drifted shut.', 'Break in and search', 'Leave it be', 'Old logbooks with fifty years of ice data, and crates of preserved samples.', 'The roof came down under its snow load as they forced the door.', 'They saluted the old station and passed by.'],
    ['🌡', 'A sudden thaw is turning the camp to slush. The core site may be unreachable in a day.', 'Rush the last cores', 'Move camp to rock', 'They pulled the last cores hours before the site flooded.', 'The drill tent sank into the slush with the rig inside.', 'They moved to bedrock and lost the last cores.'],
    ['🐕', 'The lead sled dog refuses to cross a snow slope. The dogs are usually right.', 'Overrule the dog', 'Trust the dog', 'Nothing happened. The dog sulked all the way across.', 'The slope avalanched. They dug out two sledges and lost a third.', 'They went around. An hour later the slope slid on its own.'],
    ['📡', 'The radio mast is down. Climbing it in this wind is the only way to report in, or to call for help.', 'Climb and fix it', 'Wait for calm', 'Fixed in twenty minutes. The mainland sent fresh coordinates for a hot spot.', '{c} was blown off at the second stay. A bad landing.', 'The wind dropped in the night and the mast went up.'],
    ['🔬', 'The ice radar shows a lake under two kilometres of ice. Reaching it would use the whole fuel reserve.', 'Drill to the lake', 'Keep the reserve', 'They reached the lake. Water sealed off for a million years.', 'The reserve ran dry at 1,900 metres. So close, and nothing to show.', 'The lake keeps its secrets for now.', ['Charter a fuel drop', 'An air drop of fuel made the deep hole possible, with margin.']],
    ['🧭', 'The compass is useless this far north and the GPS is glitching. The cache lies somewhere ahead.', 'Dead-reckon to the cache', 'Backtrack to the flags', '{c} paced it out to within fifty metres. Cache found.', 'They missed the cache and spent a hungry night in a snow hole.', 'Back to the flag line, and a slow, sure approach.'],
    ['🌬', 'Katabatic winds are forecast: gusts that can flatten a camp. The dig is one day from done.', 'Stay and finish', 'Strike camp now', 'The wind came late. They finished and were gone by the time it hit.', 'The wind came early and took two tents and the sample fridge.', 'They struck camp and watched the storm from the station.'],
  ],
  any: [
    ['🗞', 'A sponsor radios an offer: a bonus if the team plants a flag at the goal a day early.', 'Race for the bonus', 'Keep the pace', 'They made it with hours to spare. The bonus is theirs.', 'Rushing cost them an injury and a broken instrument.', 'Steady pace. The sponsor will cope.'],
    ['🎲', 'The crew is restless. {c} proposes a risky side trip everyone has been whispering about.', 'Allow the side trip', 'Hold the line', 'The side trip paid off, and morale is sky-high.', 'It went wrong. An argument, an injury, and a sullen camp.', 'Grumbling, but the plan held.'],
    ['📦', 'One of the supply crates turns out to be mislabelled. It could be worthless or exactly what they need.', 'Open it and improvise', 'Leave it sealed for return', 'Spare parts and good rations. A lucky mistake.', 'Paint. Forty kilos of paint, carried all this way.', 'They left the mystery crate strapped down.'],
    ['🤒', 'The team doctor wants to send {c} home. {c} is the only one who can run the key instrument.', 'Keep {c} working', 'Send {c} home', '{c} pulled through and got the best readings of the trip.', '{c} collapsed. Now there is no operator and a stretcher to carry.', 'A replacement was flown in, slower but steady.'],
    ['🕵', 'Someone has been through the expedition notes. A journalist with the team is the obvious suspect.', 'Confront them', 'Lock up the notes', 'The journalist confessed, and traded a tip from a rival expedition to stay.', 'Wrong person. The real thief left that night with the best maps.', 'The notes went under lock and key.'],
    ['🎒', 'Travelling light would double the pace. It means leaving the reserve food behind.', 'Travel light', 'Carry the reserve', 'Fast and lean. They gained a day and never missed the food.', 'The weather turned and the food ran out. A grim two days.', 'Heavy packs, full bellies.'],
    ['🧑‍🔧', 'A drifter joins the camp fire and claims to know this ground better than any map.', 'Hire the drifter', 'Send them on their way', 'The drifter knew a way nobody had charted, straight to the best ground.', 'The drifter left before dawn with the petty cash and a radio.', 'They wished the drifter luck and kept the map.'],
    ['⏳', 'The permit expires in three days. The work needs five.', 'Work past the permit', 'Pack up on time', 'Nobody checked. The extra days were the richest.', 'Inspectors arrived on day four. A fine, and the last finds were seized.', 'They left on time with what they had.', ['Pay for an extension', 'A fee to the right office bought the extra days, legally.']],
    ['📷', 'A film crew offers a fee to follow the team for a day, and wants "something dramatic".', 'Give them drama', 'Give them a quiet day', 'The stunt went perfectly. The fee and the fame are welcome.', 'The stunt went wrong on camera. Injuries, and the whole world saw.', 'A dull film, a small fee.'],
    ['🧯', 'A stove fire damaged the main tent in the night. They can patch it, or push on to shelter ahead.', 'Push on tonight', 'Patch and rest', 'They reached shelter by dawn, tired and ahead of plan.', 'Exhausted, they lost the trail in the dark and a pack with it.', 'A patched tent and a decent sleep.'],
    ['🪙', 'A local official hints that a "survey fee" would make certain problems on the road disappear.', 'Refuse to pay', 'Change the route', 'They called the bluff. The official waved them through.', 'The road ahead grew checkpoints. Delays and confiscations.', 'A different road, a longer one.', ['Pay the fee', 'The fee was paid and the road stayed open.']],
    ['🌠', 'The whole team is exhausted, and there is one perfect day of weather left.', 'Use the day', 'Rest the team', 'One last push in perfect weather. The best day of the trip.', 'Tired hands make mistakes. A fall, and broken equipment.', 'They slept, and woke up human again.'],
  ],
};
// more situations, added to the same database
const EXSCN2 = {
  mountains: [
    ['🏔', 'A hidden valley opens below the pass, green and warm, with smoke rising from a single chimney.', 'Climb down to it', 'Keep to the ridge', 'A hermit geologist lives there. He traded forty years of notes for news of the world.', 'The descent took all day and the climb back out took two more.', 'They waved at the chimney from the ridge and pressed on.'],
    ['🪨', 'A boulder the size of a house is balanced above the trail, rocking slightly in the wind.', 'Run underneath it', 'Cut a new path around', 'They sprinted through one at a time. The boulder never moved.', 'It moved. Nobody was under it, but the pack mule was.', 'Half a day with picks and ropes, and a safe new path.'],
    ['🔭', 'From the summit cairn the whole range is visible, and one far peak glints oddly in the sun.', 'Detour to the glinting peak', 'Note it for next year', 'Quartz veins shot with gold. The detour paid for the whole trip.', 'It was ice on bare rock. Two days spent chasing a reflection.', 'They marked the bearing in the logbook.'],
    ['🐺', 'Wolves have been following the team for two days, closer each night.', 'Hunt them off', 'Build fires and keep watch', 'A few warning shots and the pack melted away into the forest.', 'The hunt scattered the team in the dark. {c} came back hours later with a twisted ankle.', 'Long nights by the fire, and nobody lost.'],
    ['🎒', '{c} wants to try a new lightweight climbing rig that has never been tested in real cold.', 'Try the new rig', 'Stick with the old gear', 'The new rig was a revelation. They climbed twice as fast.', 'A buckle froze solid halfway up a pitch. A slow, scary retreat.', 'The old gear groaned and worked as it always had.'],
    ['⛺', 'The only flat ground for a camp is right in the path of an old avalanche chute.', 'Camp in the chute', 'Sleep roped to the cliff', 'A calm night and a good rest on flat ground.', 'A small slide in the night buried the cook tent and half the food.', 'An uncomfortable night hanging off the rock, but everyone woke up.'],
    ['💎', 'A crystal pocket glitters inside a crack too narrow for anyone but the smallest climber.', 'Send {c} into the crack', 'Leave it for another expedition', '{c} wriggled out with a bag of perfect crystals.', '{c} got stuck for three hours. The crystals stayed where they were.', 'They took a photograph of the glitter and climbed on.'],
    ['📜', 'An old shepherd says the mountain spirit takes anyone who climbs on the night of the new moon. It is the new moon.', 'Climb anyway', 'Wait one night', 'No spirits, only a clear sky and a fast climb.', 'A rockfall in the dark. The crew is muttering about spirits.', 'The shepherd nodded approvingly as they waited.'],
    ['🧗', 'The direct route up the face is two days faster but needs every rope they own.', 'Climb the face', 'Take the long gully', 'Rope after rope, pitch after pitch, and they topped out early.', 'They ran out of rope three pitches short and had to abseil all the way down.', 'The gully was long and loose, and it went.'],
    ['🌡', 'The thermometer has dropped to forty below. The diesel in the generator is turning to jelly.', 'Keep the generator running', 'Shut it down and huddle', 'A trick with a blowtorch kept the diesel flowing all night.', 'The generator seized and cracked its block. No power for the drills.', 'A cold, dark night, and the generator started again at dawn.', ['Burn spare fuel to warm the tank', 'Expensive, but the generator purred all night.']],
    ['🦌', 'A herd of wild ibex has been using a hidden trail across the cliffs. It looks just wide enough.', 'Follow the ibex trail', 'Stay on the map', 'The ibex knew best. A shortcut no map shows.', 'Wide enough for ibex. Not for people with packs.', 'The map route held no surprises.'],
    ['🔥', 'A spark from the stove caught the tent. It is out, but the spare sleeping bags are scorched.', 'Push on regardless', 'Send for replacements', 'Everyone doubled up and nobody complained much.', 'A freezing night with half the bags. {n} of the crew have frostnip.', 'A runner brought fresh bags up from the hut in a day.'],
    ['⚡', 'A thunderstorm is building over the summit, and the survey stakes are all metal.', 'Finish the survey', 'Get off the summit now', 'They hammered the last stake as the first drops fell, and ran.', 'Lightning struck the summit stake. Nobody hurt, but every instrument is fried.', 'They scrambled down and watched the lightning from below.'],
    ['🪦', 'A memorial cairn marks where another expedition was lost. Their gear is still scattered around it.', 'Salvage their gear', 'Leave the memorial in peace', 'Their abandoned samples were still sealed and perfectly preserved.', 'The crew were spooked by the salvage. Two quit on the spot.', 'They added a stone to the cairn and moved on.'],
    ['🌄', 'Dawn reveals the ore seam they came for, high on a slope in full sun. Snow on it will soften by noon.', 'Climb before the sun hits', 'Wait for a colder day', 'They were on and off the slope before it warmed.', 'They were too slow. The slope sloughed and swept the samples away.', 'A cold day came two days later, and the climb was safe.'],
    ['🎯', 'A rival survey team offers to share their mapping data if the two teams combine for the summit push.', 'Join forces', 'Climb alone', 'Two teams, twice the data, and a friendship for life.', 'The rivals took the data and left in the night.', 'They climbed alone and kept their secrets.'],
    ['🚡', 'An old miners cableway still crosses the valley. The cable looks rusty but whole.', 'Ride the cableway', 'Walk down and up', 'It creaked, it swayed, and it saved two days of walking.', 'The car jammed halfway. A long, cold rescue with ropes.', 'Down the valley and up the other side, one step at a time.'],
    ['❄', 'Fresh snow has buried the trail markers. {c} thinks they know the way from memory.', 'Trust {c}', 'Probe for the markers', '{c} led them straight to the next marker.', '{c} remembered the wrong valley. A day lost walking back.', 'Slow probing found every marker.'],
    ['🏕', 'A climbing club offers their stocked base hut, in exchange for helping carry their injured member down.', 'Take the deal', 'Decline and press on', 'The injured climber recovered, and the hut stores fed the team for a week.', 'The carry took three days, longer than anyone guessed.', 'They wished the club well and kept their schedule.'],
    ['🧲', 'The magnetometer is going wild. Something huge and metallic lies under the glacier ice.', 'Cut down through the ice', 'Log the readings only', 'A meteorite, iron and nickel, the size of a car.', 'They cut for a day and hit a meltwater channel. The pit flooded.', 'The readings will make a fine paper.'],
  ],
  desert: [
    ['🌵', 'A field of giant cacti hides the entrance to an old smugglers tunnel.', 'Explore the tunnel', 'Mark it and keep moving', 'The smugglers left in a hurry. Their last cargo is still here.', 'The tunnel was full of rattlesnakes. Everyone got out, barely.', 'They marked the spot for a better-armed team.'],
    ['🦅', 'Vultures circling ahead means something died out there, or someone is in trouble.', 'Go and look', 'Steer clear', 'A stranded geologist, dehydrated but alive. Grateful, and full of tips.', 'A dead camel and a sandstorm on the way back.', 'They gave the vultures a wide berth.'],
    ['⛺', 'A nomad camp invites the team to stay three days for a wedding feast.', 'Stay for the wedding', 'Thank them and move on', 'Three days of feasting, and the groom\'s father knows where the oil seeps are.', 'Three days lost, and a terrible stomach bug for half the crew.', 'They left gifts for the couple and drove on.'],
    ['🔩', 'The drill bit has snapped deep in the hole. Fishing it out could take days.', 'Fish for the bit', 'Abandon the hole', 'A clever hook rig brought it up in hours.', 'Two days of fishing and the bit is now even deeper.', 'They moved the rig over fifty metres and started fresh.', ['Buy a new bit from the depot', 'A new bit came in by truck and drilling never stopped.']],
    ['🌫', 'Morning mist on the desert is so rare that the old men say it marks hidden water.', 'Dig where the mist lies', 'Ignore the legend', 'Water at two metres. The trucks drank their fill.', 'Dry sand all the way down. A wasted morning.', 'The mist burned away by nine.'],
    ['🏛', 'A half-buried tomb has a door with a pressure plate in front of it.', 'Step on the plate', 'Dig around the door', 'The plate opened the door. Inside, treasures from a forgotten king.', 'The plate triggered a sand trap. The diggers were buried to their necks.', 'Slow work, but they opened the side wall safely.'],
    ['⛽', 'The fuel trucks are running hotter than they should. The radiators are clogged with sand.', 'Push the engines', 'Stop and clean them', 'The engines held. They covered double the distance.', 'An engine seized in the middle of nowhere. A long tow.', 'Half a day of cleaning, and the engines ran cool again.'],
    ['🪨', 'A rock arch on the horizon is covered in ancient carvings of oil lamps and flames.', 'Survey around the arch', 'Stay on the grid', 'The carvings marked an old seep. The ground there is soaked in crude.', 'Just carvings. Beautiful, and worthless to a driller.', 'The grid gave the usual results.'],
    ['🦗', 'A locust swarm is heading straight for the oasis where the team was going to resupply.', 'Race the swarm', 'Wait it out', 'They beat the swarm by an hour and filled every tank.', 'The swarm arrived first. The oasis was stripped bare.', 'Two days later the swarm had passed and the oasis recovered.'],
    ['🌡', 'The ground temperature is high enough to fry an egg. The instruments are starting to fail.', 'Keep surveying', 'Cover the instruments and wait', 'The readings came out perfect before the heat won.', 'Two instruments melted. Their data is gone.', 'Covered and cooled, the instruments lived to work at night.'],
    ['🏇', 'A horseman offers to race the team truck for a bag of salt. If he wins, they owe him two jerrycans.', 'Accept the race', 'Decline', 'The truck won by a nose. The horseman laughed and showed them a shortcut.', 'The horse won easily. Two jerrycans gone.', 'He shrugged and rode off.'],
    ['⛺', 'A dust devil is spinning across the camp right now.', 'Grab the tents', 'Take cover in the trucks', 'They held the tents down and nothing blew away.', 'The dust devil took a tent and the survey charts with it.', 'From the trucks they watched it pass. Only sand in everything.'],
    ['💀', 'A sign in four languages warns of an old minefield. The direct route crosses it.', 'Follow the old tank tracks', 'Go around the minefield', 'The tank tracks were safe. They saved a full day.', 'A mine went off behind the last truck. Nobody died, but the truck is gone.', 'The long way round, with nobody counting steps.'],
    ['🔮', 'A fortune teller at the market says the team will find riches if they turn east at the red rock.', 'Turn east', 'Keep the plan', 'There was a red rock. East of it, an old oil seep bubbling in the sand.', 'East was a dead end of salt marsh.', 'The fortune teller was not heard from again.'],
    ['🚧', 'A collapsed bridge over a dry gorge. The trucks could jump the gap if the drivers are brave.', 'Jump the gap', 'Drive the long way around', 'Three trucks flew across, cheered all the way.', 'The fourth truck fell short. Nobody was in it, but the cargo was.', 'Two days around the gorge.'],
    ['🪶', 'An old guide offers his services. He is very old, and very sure.', 'Hire the old guide', 'Use the satellite maps', 'He knew every dune by name and led them to the richest ground.', 'He fell asleep and they drove all night in the wrong direction.', 'The satellite maps worked fine.'],
    ['🎪', 'A traveling market has set up in the ruins, selling everything from water pumps to fake maps.', 'Shop for gear', 'Keep moving', 'A spare pump and a real map, both for a bargain.', 'The pump broke the next morning. The map was a fake.', 'They drove past without stopping.'],
    ['🌙', 'A full moon makes the desert as bright as day. The heat is gone.', 'Drill all night', 'Rest and drill tomorrow', 'A full shift under the moon, and the hole went deep.', 'Scorpions came out in the cool. {n} stings by morning.', 'They slept, and drilled in the cool dawn.'],
    ['🐫', 'A camel has gone lame, and it carries the drinking water.', 'Leave it and split the load', 'Rest the camel a day', 'The crew carried the water and the camel trotted along behind, empty.', 'The water skins burst on the second day. Rationing began.', 'A day of rest and the camel walked on.'],
    ['🛢', 'The well is producing, but the gas burning off it can be seen for fifty miles.', 'Keep it burning', 'Cap it until the trip ends', 'The flare drew buyers from three towns. A ready market.', 'The flare drew bandits too. They took the spare parts.', 'Capped and quiet, the well waits for the pipeline.'],
  ],
  jungle: [
    ['🌺', 'A flower blooms only once a decade, and it is blooming now, deep in a ravine.', 'Climb down for it', 'Admire it from above', 'A rare specimen worth a fortune to collectors.', 'The ravine was slick with moss. {c} slid and lost the sample case.', 'They photographed it from the rim.'],
    ['🦇', 'A cave is filled with bats, and the floor is deep in guano: a rich fertilizer worth hauling.', 'Fill the sacks', 'Leave the bats in peace', 'Sacks of guano that sold for a fortune downriver.', 'The bats swarmed. Bites, panic and a lost lamp.', 'They left the bats to sleep.'],
    ['🐊', 'Crocodiles bask on the only sandbar the boats can land on.', 'Shoo them away', 'Look for another landing', 'Some shouting and splashing and the crocodiles slid away.', 'One crocodile did not slide away. A boat is holed.', 'A muddy landing downstream, and no crocodiles.'],
    ['🧭', 'The compass points a different way every time. Something magnetic is under the forest floor.', 'Dig for it', 'Navigate by the sun', 'An iron meteorite, sunk in the clay. A strange and valuable find.', 'They dug in a circle for a day and lost the sun behind cloud.', 'Sun and stars got them through.'],
    ['🪤', 'An old hunting trap has caught a rare jaguar cub. The mother is close by.', 'Free the cub', 'Back away slowly', 'They freed the cub. The villagers heard and offered their best guide.', 'The mother arrived halfway through. Everyone ran, losing a pack.', 'They backed away and the mother never showed.'],
    ['🎋', 'Bamboo grows so thick here that cutting a path takes an hour per hundred metres.', 'Hack straight through', 'Follow the river around', 'Machetes flashing, they cut a straight path through.', 'Blisters, fatigue and a machete slip. {c} needs stitches.', 'The river route was longer and cooler.'],
    ['🏺', 'A villager offers to sell a clay pot covered in gold leaf. He swears his grandfather found it nearby.', 'Buy it and ask where', 'Decline', 'The pot was real. The grandfather\'s site was even better.', 'The gold leaf rubbed off. Paint.', 'They thanked him and moved on.', ['Pay him to show the site', 'He led them straight to a dig rich with pottery.']],
    ['🦋', 'Thousands of butterflies are migrating along the river, so thick the boats cannot see.', 'Push through blind', 'Wait for them to pass', 'They pushed through laughing, butterflies everywhere.', 'They hit a submerged log blind. The boat is holed.', 'An hour of waiting, and a beautiful sight.'],
    ['⛪', 'An abandoned mission station still has its bell tower. From the top, the whole valley would be visible.', 'Climb the tower', 'Explore the ground floor', 'From the top: the ruins of a city, half a day away.', 'The stairs collapsed. {c} is bruised and the view was never seen.', 'The ground floor held old maps of the valley.'],
    ['🐍', 'A villager warns that the path ahead is the home of a snake whose bite kills in minutes.', 'Take the path', 'Go the long way', 'They walked loud and slow. No snakes.', 'A bite on the second day. The antivenom saved {c}, just.', 'The long way had mud but no snakes.'],
    ['🏞', 'A natural rock slide pours into a deep blue pool. Locals say treasures were thrown in long ago.', 'Dive the pool', 'Keep walking', 'Gold bracelets on the bottom, green with age.', 'Deeper and colder than it looked. A diver nearly drowned.', 'They had a swim and kept walking.'],
    ['🔥', 'The porters want to stop and hold a ceremony for the river spirit. It will take the afternoon.', 'Push them on', 'Allow the ceremony', 'The porters grumbled but kept pace.', 'The porters refused to go on and three walked home.', 'An afternoon of songs, and the porters marched happily after.'],
    ['🌳', 'A giant fig tree has grown over a stone temple, its roots splitting the walls.', 'Climb into the roots', 'Sketch it from outside', 'Between the roots: a sealed chamber with jade offerings.', 'A root gave way and the team fell into a pit of water.', 'The sketches are beautiful.'],
    ['🪶', 'A tribe offers to trade feathered headdresses for the team\'s spare medicine.', 'Make the trade', 'Keep the medicine', 'The headdresses fetched a fortune in the city.', 'Fever came the next week, and the medicine was gone.', 'They kept their medicine.'],
    ['🌊', 'A tidal bore is about to roar up the river: a wall of water the canoes could ride for miles.', 'Ride the wave', 'Pull the boats ashore', 'They rode it for ten miles in an hour. Glorious.', 'The wave flipped two canoes. Supplies scattered for miles.', 'They watched it rush past from the bank.'],
    ['🏹', 'Hunters in the trees are watching the team silently. They have not raised their bows.', 'Approach them openly', 'Keep moving quietly', 'They were curious, not hostile. A friendly trade of gifts.', 'They took the gifts and then the canoes.', 'They slipped away and nobody followed.'],
    ['🗺', 'Two old maps disagree about where the temple lies. They point to opposite banks.', 'Follow the older map', 'Follow the newer map', 'The older map was right. A temple no one has seen in a century.', 'The older map was a forgery. Two days on the wrong bank.', 'The newer map led to ruins already looted, with a few scraps left.'],
    ['🦎', 'A huge lizard has taken the expedition\'s food bag up a tree.', 'Climb after it', 'Let it go', 'They got the bag back, and the lizard\'s nest was full of shiny coins.', 'The lizard won. A bitten hand and no food bag.', 'Rationed meals until the next village.'],
    ['⛈', 'The rainy season is starting early. The rivers will flood within days.', 'Push to the temple', 'Turn for higher ground', 'They reached the temple just as the rains came, and dug in dry.', 'The floods caught them in the lowlands. Gear swept away.', 'High ground and a dry camp, waiting for the rain to slow.'],
    ['🎭', 'A carved mask lies on an altar, untouched for centuries. The porters beg the team not to take it.', 'Take the mask', 'Leave it on the altar', 'A priceless mask. The porters forgave them, eventually.', 'The porters left that night. Carrying everything alone was brutal.', 'The altar keeps its mask. The porters smiled all day.'],
  ],
  ocean: [
    ['🐢', 'A sea turtle with a barnacle-covered satellite tag swims alongside the ship.', 'Follow the turtle', 'Hold course', 'It led them to a reef no chart shows, and a wreck in its shadow.', 'A day following a turtle in circles.', 'They waved goodbye and held course.'],
    ['🔔', 'A ship\'s bell is ringing somewhere in the fog. There is no ship on the radar.', 'Head for the sound', 'Steer away from it', 'A drifting wreck buoy with a bell, marking an unknown wreck below.', 'They found nothing but rocks, and nearly hit them.', 'The bell faded behind them.'],
    ['⛈', 'A waterspout is forming between the ship and the wreck site.', 'Sail around it fast', 'Wait for it to collapse', 'They slipped around it and reached the site first.', 'The waterspout turned and hit the stern. Gear washed overboard.', 'It collapsed in twenty minutes. A tense wait.'],
    ['🪝', 'The anchor is snagged on something heavy on the bottom.', 'Haul it up', 'Cut the anchor free', 'The anchor came up hooked through an old cannon.', 'The winch burned out under the strain.', 'A new anchor from the spares, and on they went.'],
    ['🦑', 'Something huge has wrapped itself around the dive cage, ten metres down.', 'Send divers to free it', 'Winch it up slowly', 'A giant squid, curious and harmless. The divers have photos of a lifetime.', 'The squid squeezed the cage flat. Two divers surfaced shaken.', 'The squid let go as the cage rose.'],
    ['🏝', 'An island not on the charts has appeared, steam rising from its peak.', 'Land and explore', 'Chart it and sail on', 'Fresh water, fruit, and a castaway\'s hoard of salvaged coins.', 'The island shook. They fled with burns from a steam vent.', 'They charted it for the navy.'],
    ['🚤', 'A speedboat is approaching fast with no flag. The radio is silent.', 'Raise the alarm and arm up', 'Hide the finds below', 'Pirates, who changed their minds at the sight of armed crew.', 'Pirates, who took the deck cargo at gunpoint.', 'They searched, found nothing on deck, and left.', ['Radio the navy patrol', 'The navy arrived in time and the speedboat fled.']],
    ['🌕', 'A king tide tonight will drop the water level over the reef further than in fifty years.', 'Walk the reef at low tide', 'Dive at normal depth', 'Wreckage exposed on the dry reef. They picked it up like shells.', 'The tide came back faster than expected. A desperate swim.', 'Steady diving, steady finds.'],
    ['⚓', 'A rival ship has anchored right over the wreck and is refusing to move.', 'Dive under them', 'Wait them out', 'They dove under the rivals\' noses and took the best pieces.', 'The rivals saw them and cut the dive lines.', 'Three days of waiting, and the rivals left empty-handed.'],
    ['🌀', 'A whirlpool forms over the wreck at every change of tide.', 'Dive between tides', 'Wait for calm weather', 'Fast diving in the gaps, and good finds.', 'A diver was caught in the swirl. A terrifying rescue.', 'Calm weather came on the fourth day.'],
    ['🎣', 'A fishing fleet has netted an old chest. The captain wants a fortune for it.', 'Haggle hard', 'Pay his price', 'He took a third of his price. Inside, silver coins.', 'He sold it to the rival ship out of spite.', 'Pricey, but the chest is theirs and it is full.'],
    ['🪸', 'A coral garden is so beautiful the crew begs to film it instead of working.', 'Keep working', 'Let them film', 'Work done early, and the crew forgave the captain by dinner.', 'A grumpy crew rushed a dive and dropped a lift bag.', 'The film will sell. The work waited a day.'],
    ['📦', 'Shipping containers from a recent wreck are floating everywhere. Salvage law says they belong to the finder.', 'Haul in the containers', 'Stick to the old wreck', 'Electronics, tools and furniture. A windfall.', 'The containers held cheap plastic toys. A wasted day.', 'They stayed focused on the old gold.'],
    ['🐬', 'Dolphins are riding the bow wave and seem to be leading the ship toward a reef.', 'Follow the dolphins', 'Ignore them', 'Beyond the reef: shallow water and an untouched wreck.', 'They scraped the reef. The pumps ran all night.', 'They held course and the dolphins peeled away.'],
    ['🌊', 'A rogue wave is spotted on the radar, heading straight for the ship.', 'Turn into it', 'Run before it', 'Bow first, they rode it out with barely a scratch.', 'It broke over the bridge. Windows smashed, radar down.', 'They ran, and it passed harmlessly behind.'],
    ['🔎', 'An underwater cave behind the wreck may hold cargo that washed in over centuries.', 'Dive the cave', 'Work the open wreck', 'The cave was a treasure trap. Coins carpeted the floor.', 'Silt clouded the cave. Divers lost their way for a frightening hour.', 'The open wreck gave up its share.'],
    ['🏴', 'The wreck turns out to be a pirate ship, not a merchantman. Pirate ships were often rigged with traps.', 'Search the captain\'s cabin', 'Search the hold only', 'The captain\'s cabin held a strongbox of gems.', 'A rusted grenade went off in the cabin. Nobody hurt, but the cabin is gone.', 'The hold had barrels of rum and a few coins.'],
    ['🦀', 'Giant crabs have colonized the wreck. They are angry and the size of dinner plates.', 'Fight through them', 'Bait them away with fish', 'The crabs gave up. And they made a fine dinner.', 'Pinched suits, torn hoses and a retreat.', 'A bucket of fish and the crabs wandered off.'],
    ['🌅', 'The whole crew is exhausted after a week of diving. One more day of diving would finish the site.', 'Dive one more day', 'Rest the crew', 'The last day found the purser\'s chest.', 'Tired divers make mistakes. A bad tangle on the last dive.', 'A rest day and the site was finished the day after.'],
    ['💡', 'The underwater lights have failed. The best part of the wreck is in total darkness.', 'Dive with torches', 'Wait for new lights', 'Torches were enough, and the darkness held a full cargo hold.', 'A torch failed deep inside. A dangerous blind exit.', 'New lights came by supply boat. Slow but safe.'],
  ],
  arctic: [
    ['🧭', 'The magnetic pole has drifted. All the old maps are now off by several degrees.', 'Correct by eye', 'Recalibrate the instruments', 'Old hands navigated perfectly by eye.', 'They missed the depot by twenty kilometres. A hungry detour.', 'A day of recalibration, and dead-on navigation after.'],
    ['🧊', 'An iceberg has run aground near the camp and is starting to tip.', 'Sample it quickly', 'Move the camp', 'Fresh samples from deep ancient ice before it rolled.', 'It rolled while they were on it. A desperate swim in freezing water.', 'They moved camp and watched it roll.'],
    ['🦭', 'A walrus colony has occupied the beach where supplies were cached.', 'Drive them off', 'Wait for them to move', 'With noise and patience they moved the herd.', 'A bull walrus charged and crushed half the supply crates.', 'Three days later the walruses left.'],
    ['🛰', 'The satellite phone is dead. The team has lost contact with base.', 'Carry on the plan', 'Head back toward the coast', 'They carried on and the phone revived itself a day later.', 'Without weather reports they walked into a blizzard.', 'Back toward the coast, and contact by evening.'],
    ['🧪', 'A sample from deep in the ice is starting to fizz. It may hold ancient gases.', 'Bottle it fast', 'Let it vent safely', 'Ancient air trapped for a hundred thousand years. Priceless to science.', 'The bottle burst in the tent. Nobody hurt, but the lab is a mess.', 'It vented quietly and they recorded the readings.'],
    ['🦊', 'Arctic foxes have been stealing food every night. Traps would stop them.', 'Set traps', 'Guard the food', 'No more thefts, and fox pelts worth a little in town.', 'A trap caught {c}\'s hand instead. A painful lesson.', 'Long night watches, and the food stayed safe.'],
    ['🏔', 'A glacier has cracked open, revealing a tunnel of blue ice running deep inside.', 'Go into the tunnel', 'Sample at the entrance', 'Deep inside, layers of ash from ancient volcanoes. Rare and valuable.', 'The tunnel groaned and collapsed behind them. They dug out just in time.', 'Entrance samples, and no risk.'],
    ['⛽', 'A fuel drum dropped by plane last year should be somewhere within five kilometres.', 'Search for the drum', 'Ration the fuel', 'Found it, full and sealed. Plenty of fuel for the rest of the trip.', 'Not found. A day of fuel wasted searching.', 'Cold meals, but they made it.'],
    ['🎿', 'The snow is perfect for skiing. The team could cover double the distance, but the sledges might break loose.', 'Ski hard', 'Walk the sledges', 'Flying across the ice, a full day ahead by evening.', 'A sledge broke loose and slid into a crevasse.', 'Steady walking and every sledge safe.'],
    ['🌨', 'Hail the size of marbles is hammering the camp.', 'Protect the instruments', 'Protect the tents', 'Instruments unharmed, tents patched by morning.', 'The tents tore open. A freezing night for everyone.', 'The tents held, and one instrument was dented.'],
    ['🐋', 'A whale carcass has washed up on the ice, and something is feeding on it.', 'Go and see what it is', 'Stay away', 'A rare deep-sea shark, beached and dead. A scientific prize.', 'A polar bear, very much alive and very protective.', 'They gave it a wide berth.'],
    ['🔦', 'The polar night has fallen early. Working by headlamp is slow and cold.', 'Work through the dark', 'Wait for the twilight hours', 'Headlamps and grit got the work done.', 'A fall in the dark broke {c}\'s arm.', 'Short workdays at twilight, and nobody hurt.'],
    ['🗻', 'A nunatak, a rock peak poking through the ice, may hold meteorites collected by the moving ice.', 'Search the nunatak', 'Keep to the plan', 'Three meteorites, sitting on the ice like eggs.', 'Rotten ice around the rock. A sledge broke through.', 'They kept to the plan.'],
    ['🚁', 'A rescue helicopter offers to drop them at the core site, but it has to leave now.', 'Fly now', 'Travel overland', 'Dropped at the site in an hour, a week ahead of schedule.', 'The pilot dropped them at the wrong ridge.', 'A long overland trek, but sure.', ['Pay extra for a careful landing', 'The pilot took his time and landed right on the mark.']],
    ['❄', 'Snow is drifting into the station faster than the team can dig it out.', 'Dig through the night', 'Abandon the lower floor', 'They dug all night and saved every room.', 'Exhausted diggers, and the generator shed collapsed anyway.', 'They moved up a floor and kept warm.'],
    ['🧭', 'A strange signal on the old frequency sounds like Morse code, from an abandoned base.', 'Investigate the base', 'Report it and keep working', 'An old automatic beacon still logging weather data for decades. A treasure for science.', 'The base was full of snow and hazards. A wasted, scary day.', 'They reported it and stayed on task.'],
    ['🌋', 'Steam is rising from a vent in the ice. There may be a hidden volcano below.', 'Sample the vent', 'Keep well clear', 'Minerals no one has seen in polar ice before.', 'The ice around the vent was thin. A boot went through into hot water.', 'They mapped the vent from a distance.'],
    ['📻', 'Another expedition radios for spare batteries. They are a day away.', 'Take them batteries', 'Say you cannot spare any', 'Grateful neighbours shared their data and their whisky.', 'A day lost, and a storm on the way back.', 'They wished them luck over the radio.'],
    ['🦴', 'A frozen mammoth calf is visible through the ice, perfectly preserved.', 'Cut it out', 'Photograph and log it', 'A whole mammoth calf. Museums will fight for it.', 'The ice cracked as they cut. The calf sank into a meltwater pool.', 'The photographs made headlines.'],
    ['🌬', 'Wind is scouring the snow away and revealing the blue ice beneath. Perfect drilling, but bitter cold.', 'Drill now', 'Wait for the wind to ease', 'Perfect cores from the clean blue ice.', 'Frostbite took two fingertips from the drill crew.', 'Calm came the next day, and the cores were good.'],
  ],
  any: [
    ['🎂', 'It is {c}\'s birthday, and the crew wants a day off to celebrate.', 'Celebrate', 'Keep working', 'A day of cake and laughter. The crew worked twice as hard after.', 'The celebration went too far. A hungover crew broke a winch.', 'Work went on, and {c} got a card.'],
    ['💌', 'A message from home: one of the crew has a sick parent and wants to leave now.', 'Ask them to stay', 'Send them home', 'They stayed and threw themselves into the work.', 'They stayed, distracted and unhappy, and made a costly mistake.', 'They went home, and the team covered for them.'],
    ['📈', 'Prices for what the expedition is hunting just spiked on the world market.', 'Rush to finish and sell', 'Stick to the plan', 'They sold at the peak. A fine profit.', 'They rushed and broke equipment. The price fell before they got home.', 'Steady work and a fair price.'],
    ['🔧', 'The expedition truck needs a part only available in a town half a day away.', 'Send for the part', 'Jury-rig a fix', 'The part arrived and the truck ran perfectly.', 'The rider got lost. Two days for one part.', 'Wire and tape held for the rest of the trip.'],
    ['🎖', 'A government official arrives, offering a medal if the team publicizes its finds.', 'Accept the publicity', 'Keep things quiet', 'Medals and fame. Sponsors called with offers.', 'Rivals read the press and rushed to the site.', 'Quiet work and a peaceful trip.'],
    ['🐕', 'A stray dog has adopted the expedition and follows everywhere.', 'Keep the dog', 'Send it back to town', 'The dog sniffed out a hidden cache on day three. Good dog.', 'The dog ate half the dried meat in one night.', 'The dog trotted home.'],
    ['🗝', 'A locked strongbox turns up among the supplies. Nobody packed it.', 'Break it open', 'Hand it to the authorities', 'Inside: a sponsor\'s bonus in gold coins. A nice surprise.', 'Inside: someone else\'s papers, and now the police have questions.', 'The authorities thanked them and sent a reward later.'],
    ['🧮', 'The accountant says the expedition is over budget and wants to cut the last week.', 'Overrule him', 'Cut the last week', 'The last week found the best of the trip.', 'The money ran out and the team went home owing wages.', 'A shorter trip, and the books balanced.'],
    ['🎻', '{c} plays the fiddle every night. Morale is high, but nobody is sleeping.', 'Let them play', 'Ask for quiet nights', 'Music and laughter. The happiest crew in years.', 'Exhausted crew, and a mistake born of tiredness.', 'Quiet nights and steady days.'],
    ['🚑', 'A nearby village has an outbreak of fever and asks the team doctor for help.', 'Send the doctor', 'Keep the doctor with the team', 'The doctor saved lives, and the village gave the team supplies and guides.', 'The doctor caught the fever and the team went without care.', 'The team kept its doctor, and the village managed.'],
  ],
};
for (const k of Object.keys(EXSCN2)) EXSCN[k] = [...(EXSCN[k] || []), ...EXSCN2[k]];
const EXSCN3 = {
  caves: [
    ["🦇","A colony of bats blocks the only dry passage. Beyond it, {c} can see something glinting.","Push through the bats","Find another way","A storm of wings, then a chamber full of crystal.","The bats panicked, lamps went out, and {n} of the crew took falls in the dark.","A longer crawl, and nothing lost."],
    ["💧","An underground river runs fast and cold. The far bank has untouched galleries.","Swim the river","Stay on this bank","They crossed on a line and found a gallery nobody has ever seen.","The current took the packs and nearly took {c}.","They mapped this bank carefully."],
    ["🕯","The air is getting thin and the candles burn low. The best chamber is just ahead.","Go on quickly","Turn back to fresh air","In and out in ten minutes, with full sample bags.","Two of the crew passed out and had to be dragged clear.","Fresh air, clear heads, a slower day."],
    ["🪨","A boulder choke blocks the passage. {c} thinks one good shove would clear it.","Shift the boulders","Leave the choke alone","It rolled clear and opened a whole new level.","The roof came with it. The way back took hours to dig out.","They left the choke for a better-equipped team."],
    ["🎨","The walls are covered in ancient paintings. Taking a slab would be worth a fortune.","Cut out a slab","Photograph and leave","The slab came away clean. A museum will pay dearly.","The slab shattered, and the dust ruined the instruments.","The photographs alone caused a stir back home."],
    ["🕳","A shaft drops straight down. A dropped stone takes six seconds to land.","Rope down the shaft","Mark it on the map","At the bottom: a lake, and a beach of raw gemstones.","The rope frayed on the lip. {c} is lucky to be alive.","It is on the map for next time."],
  ],
  ruins: [
    ["🗝","A bronze door stands sealed, with a warning carved above it.","Force the door","Translate the warning first","Behind it, shelves of gold vessels, untouched.","The warning was about the ceiling. {n} of the diggers are hurt.","The warning said \"storeroom\". They opened it safely, a day later."],
    ["🐍","The richest trench is full of snakes sunning themselves.","Clear them and dig","Dig elsewhere","Snakes cleared, and the trench gave up a hoard of coins.","A bite. The doctor is busy and the dig is at a standstill.","The second trench was poorer but peaceful."],
    ["🏛","A local official offers to look the other way on export papers, for a share.","Take the deal","Do it by the book","The crates sailed through. Everything reached home.","The official took the share and the best pieces, then vanished.","The paperwork took a week, and every piece is legal."],
    ["⚱️","A sealed jar is heavy and rattles. Opening it here risks whatever is inside.","Open it now","Crate it for the lab","Coins. Hundreds of them, bright as the day they were buried.","Papyrus, which turned to dust the moment the air touched it.","The lab will open it properly."],
    ["🌧","The rains are a week early and the trenches are flooding.","Dig through the rain","Cover the site and wait","They saved the mosaic floor hours before the flood.","A trench wall slumped, burying the tools and a season of work.","Tarpaulins held. The site kept."],
    ["🗺","A shepherd sells a hand-drawn map to \"the real palace\", a day away.","Follow the map","Stay on the known site","The shepherd was right. The palace steps are still there.","A day wasted, and the shepherd is richer.","They kept digging where the walls already showed."],
  ],
  volcano: [
    ["🌋","A lava tube leads deeper than any survey has gone. The walls are still warm.","Enter the tube","Survey from the mouth","The tube opened onto walls of raw metal ore.","A gas pocket. {n} of the crew were carried out.","They mapped the entrance and moved on."],
    ["☁️","The gas meters are climbing. The richest vent is fifty metres on.","Dash for the vent","Back off and wait","Masks on, in and out, with the best samples of the trip.","The masks were not enough. A bad hour and a ruined day.","The wind cleared the gas by evening."],
    ["🧪","The crater lake is acid, but there are crystals growing on its shore.","Wade out for the crystals","Use the long poles","Worth every burn on their boots.","The acid ate through the boat and the sample cases.","The poles reached a few small ones."],
    ["🔥","A fresh lava flow has cut the path. {c} says the crust will hold a person.","Cross the crust","Go the long way","It held. They saved a day and kept their nerve.","It did not hold everywhere. One bad burn and lost gear.","A long hot detour."],
    ["📈","The seismograph shows the tremors building toward something.","Keep drilling","Move camp to the ridge","The tremors faded and the drill hit a rich seam.","The camp slid forty metres downhill in the night.","From the ridge they watched a small eruption, safely."],
    ["💎","Diamonds, in the wall of an unstable vent, within reach of an arm.","Chip them out","Leave the vent alone","A pocketful of rough diamonds.","The vent wall gave way. {c} was pulled back by the belt.","They looked, and left."],
  ],
  abyss: [
    ["🦑","A shape as long as the ship passes under the submersible. It seems curious.","Follow it down","Hold position","It led them straight to a wreck nobody has charted.","It was not curious. It was hungry. The manipulator arm is gone.","It lost interest and sank away."],
    ["🔩","A bolt on the viewport is weeping seawater. The treasure hold is in sight.","Finish the dive","Abort and surface","The bolt held, and the hold was full.","The viewport cracked. An emergency ascent, and weeks of repairs.","Up safely. The bolt was replaced in an hour."],
    ["🕯","The lights fail. In the dark, the sea floor is glowing.","Go toward the glow","Wait for the lights","A field of glowing vents, and gold-bearing chimneys around them.","They drifted into a canyon wall in the dark.","The lights came back after a long ten minutes."],
    ["⚓","The wreck has shifted. Her strongroom is now under a leaning mast.","Cut in under the mast","Work the outer holds","The strongroom door fell open. Chests, stacked three deep.","The mast came down across the tether.","The outer holds gave a modest haul."],
    ["🌊","The surface ship reports a storm arriving in two hours. The dive needs three.","Finish the dive","Surface early","They surfaced into the first squall with the nets full.","Recovery in a gale. The crane is bent and half the haul is back on the bottom.","On deck and lashed down before the wind."],
    ["📻","A faint sonar ping, regular as a heartbeat, comes from deeper in the trench.","Investigate the ping","Ignore it","A lost research sub, with its strongbox intact.","It was an old mine. They backed away very slowly, and lost the day.","They logged it for the navy."],
  ],
  orbit: [
    ["🛰","The station is tumbling faster than planned. Docking will be rough.","Dock anyway","Match the spin slowly","A hard dock, a cheer, and hours saved.","The docking ring bent. Half the modules are now out of reach.","Slow and smooth. The fuel gauge noticed."],
    ["☄️","A debris shower is forecast. The best lab module is on the exposed side.","Strip the lab first","Shelter in the capsule","They got the lab out minutes before the first impacts.","A fragment went through a solar panel and the cargo net.","They watched the sparks from behind the shielding."],
    ["🔋","The old reactor on the station is still warm. Its core would be priceless.","Pull the core","Leave it sealed","The core is aboard, shielded and humming.","A coolant leak. Decontamination cost a day and a spacesuit.","Some things are better left in orbit."],
    ["👩‍🚀","{c} is on a spacewalk when the tether reel jams. The prize is three metres further.","Unclip and reach","Come back in","Three metres there, three metres back, and the prize in hand.","A slow drift, a tense rescue, and no more spacewalks this trip.","The reel was fixed and the walk repeated safely."],
    ["📡","An inspection satellite from another nation is closing in for a look.","Carry on in plain sight","Go dark until it passes","They waved. The footage made the mission famous.","A formal protest, and a legal hold on part of the cargo.","Two quiet orbits lost."],
    ["⛽","There is fuel for one more module, or for a wide safety margin on re-entry.","Take the module","Keep the margin","A tight re-entry, and the richest haul the program has ever had.","Too tight. They came down hard and far off course, and the cargo suffered.","A gentle splashdown."],
  ],
};
for (const k of Object.keys(EXSCN3)) EXSCN[k] = [...(EXSCN[k] || []), ...EXSCN3[k]];
EXSCN.abyss.push(
  ["🐋","A whale carcass on the sea floor is covered in feeding creatures, and something metal glints beneath it.","Dig under the carcass","Leave the feast alone","Under the bones: a strongbox, barnacled shut.","The scavengers turned on the submersible and fouled both thrusters.","They filmed it and moved on."],
  ["🧭","The compass is spinning. {c} thinks a huge mass of iron lies just off the plotted course.","Steer for the iron","Hold the plotted course","An ironclad nobody knew was down here, her safe still locked.","Magnetic rock. Two hours of air wasted finding nothing.","The plotted course held true."],
  ["🫧","A curtain of bubbles is rising from a crack. Past it, the floor drops into a hidden basin.","Go through the bubbles","Go around","The basin was a graveyard of ships, untouched.","Methane. The engines choked and the craft sank a hundred metres before they caught it.","The long way round cost an hour."],
  ["🔦","One battery bank is failing. There is power for the lights or the grabbing arm, not both, in the next chamber.","Arm on, lights off","Lights on, look only","Working by feel, they filled the basket.","In the dark the arm tore the basket loose. It is still falling.","They saw everything and touched nothing."],
  ["🪸","The safest route is a slow climb over a coral wall. The fast route is a narrow cut straight through it.","Take the cut","Climb over the wall","Through with a hand to spare each side.","Wedged. It took an hour of scraping to back out, and the hull shows it.","A slow, careful climb."],
  ["📼","The crew recover a ship's log from a wreck. It mentions a second vessel, \"half a league north, carrying the pay chests\".","Search to the north","Stay with this wreck","The log was honest. The pay chests were there.","Half a league of empty mud, and the oxygen clock running.","They stayed and worked the wreck in front of them."]);
EXSCN.orbit.push(
  ["🧊","A coolant line outside has frozen solid. Thawing it with the thrusters is quick and risky.","Use the thrusters","Wait for sunlight","A two-second burn, and the line ran clear.","The burn spun the capsule and snapped an antenna.","Forty minutes later the sun did the job."],
  ["💻","The old station computer still boots. Its drives hold years of research, behind a failing power bus.","Power it up and copy","Pull the drives cold","Every file copied before the bus died for good.","The surge cooked the drives and one of the laptops.","The drives are aboard. The lab will see what survives."],
  ["🚪","The hatch to the richest module is jammed. {c} suggests the pyrotechnic bolts.","Blow the bolts","Work it with the pry bar","A clean bang, and the hatch swung open.","The hatch went, and so did a chunk of the module behind it.","Two hours with a pry bar. It opened in the end."],
  ["🌞","A solar flare warning comes up from the ground. The crew can keep working or shelter behind the water tanks.","Keep working","Take shelter","The flare was weaker than forecast. A full shift gained.","A hard dose. The flight surgeon has grounded half the crew.","They played cards behind the tanks."],
  ["🪢","The cargo net is full. One more container could be lashed to the outside of the capsule.","Lash it on","Leave it behind","It rode all the way down, scorched but whole.","It tore loose on re-entry and took a heat tile with it.","They left it turning slowly in the sun."],
  ["🎥","Mission control wants a live broadcast from the station, in the middle of the busiest work shift.","Do the broadcast","Decline politely","Half the world watched. Sponsors are queuing up.","Live on air, {c} let go of a wrench. It is now its own satellite, and so is the schedule.","Work came first."]);
// ===== EXPEDITIONS, FIELD MANUAL (Dec 5): situations taken from how real expeditions work, the hazards their handbooks warn about and the rules crews actually follow. =====
// Added at the END of each region's list, so every situation already met or waiting keeps its id.
const EXSCN4 = {
  mountains: [
    ['🤕', '{c} woke at the high camp with a pounding headache and no appetite. The summit ridge is one day away.', 'Climb on, {c} too', 'Rest a day at this height', 'The headache faded with the sun and the whole team stood on the ridge by noon.', 'By the upper camp {c} was stumbling and confused. They carried {c} down through the night and lost the ridge.', 'A day of rest and hot tea. Everyone woke clear-headed.'],
    ['⛺', 'The plan says carry loads to the upper camp, then come back down to sleep. The crew want to stay up there and save the walk.', 'Sleep at the upper camp', 'Climb high, sleep low', 'They slept high, woke strong and gained a full day.', 'Nobody slept. By morning {n} of them were coughing and short of breath, and the camp had to be abandoned.', 'They dropped the loads, walked down and slept like stones.'],
    ['🫁', 'The oxygen saturation readings are in. One porter is far below the rest, but says he feels fine.', 'Keep him on the rope', 'Send him down with a partner', 'He was right. He out-climbed everyone and carried the heaviest drill.', 'He collapsed on the ice wall. Getting him down took the whole team and all of the day.', 'Two went down and radioed from the valley that evening, both well.'],
    ['🌬', 'The forecast gives one calm day before the jet stream drops back onto the peak. The team is a day short of ready.', 'Go for the window', 'Wait for the next one', 'A perfect still morning. They were up, sampled and back in camp before the wind.', 'The wind came back early. They turned round within sight of the top, with frost-nipped fingers.', 'The next window opened four days later and was just as good.'],
    ['🧗', 'The fixed ropes left on the headwall by last year\'s team are sun-bleached and frayed in places.', 'Use the old ropes', 'Fix new line', 'The old line held. The headwall took one hour, not a day.', 'An anchor pulled. {c} fell a rope-length and the team lost a pack of instruments.', 'New rope cost a day and half the hardware, and held like iron.'],
    ['☀', 'On the bright glacier {c} has lost a pair of goggles down a crevasse. There are no spares.', 'Carry on with a scarf over the eyes', 'Cut slit goggles from cardboard first', 'They reached the far side before the glare did any harm.', 'Snow blindness. {c} spent two days in a dark tent in agony, and the team waited.', 'An hour with a knife and a ration box, and {c} could see fine.']],
  desert: [
    ['💧', 'A water drum split on the track. There is enough for the straight crossing only if nothing goes wrong.', 'Hold the course', 'Turn for the old well', 'Nothing went wrong. They rolled into the oil camp with a litre to spare.', 'A sand-choked pass added a day. The team arrived dizzy and cramping, and the survey was cut short.', 'The well was brackish but full. They left with every drum topped up.'],
    ['🌡', 'It is 49 degrees at noon. The drill crew want to keep working through the heat to finish the core.', 'Work through the day', 'Work only at dawn and dusk', 'They finished the core a day early and it was a good one.', '{n} of the crew went down with heat exhaustion. The drill stood idle for two days.', 'Slow, sensible shifts. Nobody fell ill and the core came up clean.'],
    ['🌊', 'The fastest route is the dry riverbed, smooth as a road. There are thunderheads over the mountains, far away.', 'Drive the riverbed', 'Stay on the high ground', 'It stayed dry. They covered three days of ground in one.', 'The flood came down the channel with no warning. One truck was rolled over and its cargo scattered for a mile.', 'From the ridge that night they watched brown water fill the riverbed.'],
    ['🚙', 'The lead truck is sunk to its axles in soft sand. Digging it out by hand will take most of a day.', 'Winch it out with the second truck', 'Dig and lay sand ladders', 'One hard pull and it rolled free.', 'The winch cable snapped and whipped through a radiator. Now two trucks need work.', 'Hot, slow work with shovels and boards, and both trucks drove on.'],
    ['🧭', 'The compass and the satellite fix disagree by several kilometres. The dunes all look the same.', 'Trust the satellite fix', 'Stop and shoot the stars tonight', 'The fix was right. They found the survey markers within the hour.', 'The receiver had drifted. They drove half a day the wrong way and burned the fuel to prove it.', 'A clear night and a sextant put them exactly on the map.'],
    ['🦂', 'The night camp is on warm rocks, out of the wind. {c} has already shaken two scorpions out of a boot.', 'Sleep here anyway', 'Move camp onto open sand', 'Everyone checked their boots, and everyone slept.', '{c} was stung in the night. A swollen arm, a fever and a lost day.', 'They moved the camp by lamplight and slept cold and unbothered.']],
  jungle: [
    ['🦟', 'Sand flies swarm at dusk here, and their bite carries a wasting skin disease. The best dig site is right on the river flats.', 'Camp at the dig site', 'Camp on the windy ridge', 'Nets and repellent did their job. Working from the flats saved hours every day.', 'Weeks later {n} of the crew came out in sores that needed months of treatment. The dig ended early.', 'A long walk each morning, and not one bite that mattered.'],
    ['🥾', 'After six days of wading, feet are white, swollen and starting to split. The temple is two days upriver.', 'Push on', 'Stop a day to dry out', 'They limped in on schedule and rested at the temple steps.', 'Half the crew could not walk. They were carried out in the canoes and the temple stayed unreached.', 'A day with boots off by the fire, powder between the toes, and everyone could walk again.'],
    ['🌳', 'The only flat ground for camp is under giant old trees. The guide points at the dead branches overhead and shakes his head.', 'Camp under the trees', 'Clear a site in the open', 'A dry, quiet night under the canopy.', 'A branch the weight of a truck came down in the storm, flattening the stores tent.', 'Two hours with machetes made a clearing with open sky above it.'],
    ['🚣', 'The river is in flood, brown and fast. On the far bank the trail is clear; on this side it is swamp.', 'Cross now on a rope line', 'Wait for the river to drop', 'The line held and every pack crossed dry.', 'The current took a canoe and everything in it. {c} was pulled out half a mile downstream.', 'By the second morning the river had dropped a metre and they waded across.'],
    ['💊', 'The anti-malaria tablets give {c} vivid nightmares and a churning stomach. {c} wants to stop taking them.', 'Let {c} stop', 'Insist, and switch the dose to evenings', 'No fever came, and {c} worked better for the sleep.', 'Fever hit {c} ten days in. Two of the crew had to carry the stretcher out.', 'Taken with food at night, the tablets were bearable. Nobody fell ill.'],
    ['🐜', 'A river of army ants is flowing straight through the camp, and through the specimen crates.', 'Burn a firebreak around the crates', 'Move everything and wait', 'The ants turned at the smoke and the specimens were saved.', 'The fire jumped to the tarpaulins. The ants left; so did half the stores.', 'By morning the column had passed and the camp was the cleanest it had ever been.']],
  ocean: [
    ['⏱', 'The divers are due at their decompression stops, but they have just uncovered a strongbox and want ten more minutes on the bottom.', 'Give them ten minutes', 'Bring them up on schedule', 'They slung the box and still made every stop. It came aboard heavy.', 'They cut the stops short to catch up. One diver was in the chamber for a day with the bends.', 'The box was buoyed for tomorrow, and everyone surfaced clean.'],
    ['😵', 'At depth {c} is slow to answer on the comms and laughing at nothing. The lift bags are half rigged.', 'Have {c} finish the rigging', 'Send {c} up ten metres to clear', 'A deep breath and a stern word. {c} tied off the last strap perfectly.', 'Narcosis. {c} clipped the bags to the wrong frame and tore the wreck\'s deck open for nothing.', 'A few metres shallower the fog lifted, and {c} went back down sharp.'],
    ['🌀', 'The weather office gives a 36-hour window before the swell builds. A full lift of the cargo needs 40.', 'Start the full lift', 'Lift half and run for port', 'The swell was late. Every crate was aboard with hours to spare.', 'The swell arrived early with the load hanging from the crane. They cut it loose to save the ship.', 'Half the cargo, safely stowed, and a calm ride home.'],
    ['🔗', 'The robot sub\'s tether is snagged somewhere inside the wreck. It is the only one aboard.', 'Pull it free with the winch', 'Send a diver to trace the line', 'A careful pull and it slid out, cameras still running.', 'The tether parted. The robot is part of the wreck now.', 'A diver walked the line back through three compartments and unhooked it by hand.'],
    ['🧯', 'There is a smell of hot oil from the compressor that fills the diving tanks. It is still running.', 'Keep filling tanks', 'Shut down and strip it', 'It was only a slipping belt. The dive schedule held.', 'The air was fouled. Two divers surfaced sick, and every tank had to be vented and refilled.', 'Four hours with spanners found a cracked seal, replaced before it failed.'],
    ['🦈', 'Sharks have gathered under the ship since the cook started dumping scraps over the side.', 'Dive anyway, with a safety diver', 'Move the ship and stop the dumping', 'The sharks kept their distance and the dive went ahead.', 'A bump, a torn hose and a very fast ascent. Diving was called off for two days.', 'A mile upwind, in clean water, the divers had the sea to themselves.']],
  arctic: [
    ['🌫', 'Whiteout. Sky and snow are one colour and the flags marking the route have vanished. The depot is two kilometres ahead.', 'Push on by compass', 'Pitch tents where you stand', 'They walked a bearing in single file and bumped into the depot flag.', 'They walked past the depot in the white and onto thin ice. A sledge went through.', 'Twenty hours in the tents. When it lifted, the depot was in plain sight.'],
    ['🐻‍❄️', 'Fresh bear tracks circle the camp, and the food cache has been clawed. The tripwire flares are in the buried sledge.', 'Stay and guard the samples', 'Move camp tonight', 'The bear came back once, met a flare pistol and left for good.', 'It came back at 3 a.m. Nobody was hurt, but a tent and a week of rations were shredded.', 'A cold night march, and a new camp with flares on every side.'],
    ['🧤', '{c}\'s fingers have gone white and wooden after fixing the generator barehanded. The drill shift starts now.', 'Start the shift', 'Stop and rewarm properly', 'The feeling came back inside warm mitts and the drill ran all shift.', 'Frostbite, and deep. {c} will keep the fingers, but was flown out and the team is one short.', 'An hour with warm water and patience. The colour came back, and so did {c}.'],
    ['🌊', 'A lead of black open water has opened across the sea ice between the team and the station. It may close, or widen.', 'Raft the sledges across', 'Walk the edge to find a crossing', 'Lashed together, the sledges floated. Everyone crossed dry.', 'A sledge tipped. The core samples are on the sea floor and {c} is in a sleeping bag, shaking.', 'Six kilometres along the edge the ice had pressed shut, and they walked over.'],
    ['💨', 'A wind off the ice cap is building. The gauge says the tents can take it; the old hands say dig in.', 'Trust the tents', 'Build snow walls first', 'The tents sang all night and stood.', 'A pole snapped at the peak of the gale. One tent and everything loose in it went over the horizon.', 'Three hours cutting blocks. Behind the wall the stove never flickered.'],
    ['🔥', 'It is minus 40 and the crew want the stove burning in the sleeping tent all night with the vents shut.', 'Let them', 'Vents open, stove off while sleeping', 'A warm night, and nobody the worse for it.', 'By morning two had splitting headaches and one could not be woken for a full minute. Fumes.', 'A cold night in good bags, and clear heads at breakfast.']],
  caves: [
    ['🕯', 'The lighter flame is burning low and orange in the lower gallery, and everyone is breathing hard. The crystals are just below.', 'Go down for the crystals', 'Back out and ventilate', 'They held their pace, bagged the crystals and climbed out with pounding heads and full sacks.', 'Bad air. {c} passed out on the ladder and had to be hauled up by rope. The gallery is off limits.', 'They climbed back to good air. The meter confirmed it: no place to linger.'],
    ['🌧', 'It rained hard on the surface yesterday. The stream in the passage is running clear and low, for now.', 'Go on through the low crawl', 'Wait a day for the water to pass', 'The water never rose. They surveyed the far chambers in peace.', 'The flood pulse arrived a day behind the rain. They spent nine hours on a ledge above it.', 'From the entrance they watched the stream turn brown and fill the crawl to the roof.'],
    ['🤿', 'The passage ends in a pool with the roof dipping under water. A strong draught says there is air space beyond.', 'Free-dive the sump', 'Come back with dive gear', 'Three metres of cold dark water, then a huge dry chamber nobody had ever seen.', 'The sump was longer than a breath. {c} came back grey and shaking, and nobody tried again.', 'They marked the sump on the survey for a diving team.'],
    ['🥶', '{c} is soaked from the waterfall pitch and has stopped shivering. The way out is four hours.', 'Keep moving for the entrance', 'Stop, brew up, get {c} in the shelter', 'Movement warmed {c} up. They were out by dusk.', '{c} began to stumble and slur. The rescue took all night.', 'An hour in the foil shelter with hot soup, and {c} was shivering again. A good sign.'],
    ['📏', 'The survey shows the cave heading for a known system two hundred metres away. The connecting passage is a body-tight squeeze.', 'Send the smallest caver through', 'Leave it for a dig team', 'She wriggled through and shouted back from the other system. A through-trip, and a famous one.', 'Stuck fast. It took six hours and a lot of soap to get her back.', 'A fine lead for next year. They drew it in ink.'],
    ['🦇', 'The great chamber roof is black with roosting bats, and the floor is deep in droppings and dust.', 'Dig the floor for old deposits', 'Mask up and take small samples', 'Under the guano lay a bed of mineral worth more than the whole trip.', 'A week later {n} of the crew had fevers and a cough that would not shift. Cave lung.', 'Masks on, a few sample tubes filled, nobody ill.'],
    ['🪨', 'A boulder the size of a van is wedged in the roof of the only way on. Dust trickles from it when anyone speaks loudly.', 'Go under it one at a time', 'Find a bypass', 'Six held breaths, six safe passages.', 'It shifted. Nobody was under it, but the way on is gone and so is some of the gear.', 'A muddy side tube led round it. Slower, and solid.'],
    ['🔦', 'The main lamps are failing in the damp, hours in. Everyone has a backup, and a spare for the backup.', 'Carry on with backups', 'Turn back on the second light', 'The backups burned all the way to the final chamber and home.', 'Two backups died together. They came out on one lamp between four, very slowly.', 'The rule is the rule. They turned, and came back the next day with dry lamps.'],
    ['🧗', 'A shaft drops forty metres into darkness. The rope is long enough, but there is only one good anchor point.', 'Rig it on the single anchor', 'Drill a second anchor', 'The anchor never moved. The pitch led to the richest gallery yet.', 'The anchor shifted with {c} halfway down. A hard landing, a broken ankle and a long haul out.', 'Twenty minutes with the hand drill, and a rope nobody had to think about.'],
    ['💎', 'The crystal gallery is beautiful and brittle. Getting the big specimen out means breaking a path through the small ones.', 'Take the big one', 'Photograph it, take loose pieces', 'It came out whole, and it is magnificent.', 'It shattered on the first lift, along with everything around it.', 'They took what had already fallen. The gallery is still perfect.'],
    ['📻', 'The cave radio has lost contact with the surface party. They were due a weather report an hour ago.', 'Assume it is fine, carry on', 'Send two back up to check', 'The surface battery had gone flat, nothing more. The survey ran on.', 'They missed the storm warning. The exit pitch was a waterfall when they reached it.', 'The runners came back with a fresh battery and a clear forecast.'],
    ['🍫', 'The trip is running six hours over. Food is down to one bar each, and the best lead is still going.', 'Follow the lead', 'Head out', 'Another hour brought them to a chamber full of old stores and tools.', 'Hungry and clumsy, {c} slipped on the climb out. A bad sprain, a slow exit.', 'They ate the bars at the entrance, in daylight, and wrote up the lead.']],
  ruins: [
    ['📐', 'The trench has reached a rich layer, but nothing below it has been drawn or photographed yet. The season ends in days.', 'Dig straight down for the gold', 'Record each layer first', 'Under the floor lay a hoard of coins, still in its pot.', 'They cut through a painted floor without seeing it. The find is spoiled and the inspectors are furious.', 'Slow and proper. The drawings alone are worth a paper, and the coins were still there.'],
    ['🧱', 'The trench is now three metres deep in loose fill, and the sides are not shored. The good layer is half a metre further.', 'Dig the last half metre', 'Shore the sides first', 'An hour of careful trowelling brought up a bronze mirror.', 'The side slumped. {c} was dug out bruised, and the trench must be started again.', 'Timber and planks went in. The next day they dug in safety.'],
    ['📜', 'The dig permit names the lower town only. The best mound is just outside the line, and nobody is watching.', 'Dig the mound quietly', 'Apply to extend the permit', 'A tomb, untouched. Nobody asked where exactly it had been.', 'The inspector arrived on the second day. The permit is suspended and the finds are impounded.', 'The paperwork took a week. The mound will still be there next season.'],
    ['🏺', 'A painted jar has come up whole but damp, and the colours are flaking as it dries in the sun.', 'Pack it and rush it to the museum', 'Stabilise it here, slowly', 'It reached the conservators in time. The colours were saved.', 'Every bump on the road shed more paint. It arrived a plain brown jar.', 'Wrapped wet and dried over days in the shade, it kept every colour.'],
    ['🌙', 'Fresh pits were found on the far side of the site this morning. Looters, working by night.', 'Set a trap and catch them', 'Hire village watchmen', 'Caught with sacks in hand. The sacks held pieces from a tomb nobody knew of.', 'The looters were armed. Shots in the dark, a wounded guard, and the dig closed for a week.', 'The watchmen knew every face for miles. The digging stopped.'],
    ['🗝', 'A sealed doorway, plaster intact, with a row of stamped seals across it. The camera will not fit through the crack.', 'Break the seals today', 'Wait for the antiquities officer', 'Behind it: shelves of jars, a chariot wheel, and dust nobody had breathed in three thousand years.', 'The lintel was holding the roof. Opening the door dropped the ceiling on everything inside.', 'The officer came, the door was propped and opened properly, and the room was whole.'],
    ['🧪', 'The air in the newly opened chamber smells sweet and stale. The candle burns, but dimly.', 'Go in and start work', 'Leave it open to air for a day', 'A headache each, and a full day\'s finds.', 'Mould spores. {n} of the crew were coughing for a fortnight and the chamber was sealed again.', 'A day of fresh air made it safe, and the work went quickly.'],
    ['💦', 'Ground water is seeping into the lowest trench. Under it, the magnetometer shows something large and metal.', 'Pump it and dig fast', 'Draw the plan and back-fill', 'The pumps kept ahead. Out came a bronze cauldron as wide as a table.', 'The pumping undercut the trench wall and it folded in. The cauldron is under two tonnes of mud.', 'The spot is mapped to the centimetre for a dry season.'],
    ['🦴', 'The diggers have come down on human burials. The village elders have walked up to watch in silence.', 'Lift the burials', 'Stop and talk to the elders', 'The graves held fine goods, and nobody objected aloud.', 'By evening the workmen had walked off the site and the road was blocked with stones.', 'An afternoon of tea and talk. The elders chose which graves could be studied, and sent their sons to help.'],
    ['☀', 'The mud-brick walls uncovered last week are cracking and crumbling in the sun and wind.', 'Keep digging, more walls', 'Stop and cover what is exposed', 'The new rooms held a store of tablets. The old walls can be rebuilt.', 'A night of rain turned a week of walls back into mud. The plan of the building is lost.', 'Matting and mud plaster. The walls stood, and so will the record.'],
    ['🛰', 'The ground radar shows a hollow under the temple floor. The floor is a mosaic.', 'Lift the mosaic', 'Tunnel in from the side', 'The mosaic came up in panels, perfect, and under it was the treasury.', 'It broke along an old crack. The treasury was empty, and the mosaic is in four hundred pieces.', 'A week of careful tunnelling reached the hollow and left the floor untouched.'],
    ['🚚', 'The finds must go to the capital. The fast road runs through a district where trucks are stopped and searched by men with no uniforms.', 'Take the fast road', 'Go the long way with an escort', 'Waved through. The crates were in the museum vault by nightfall.', 'Two crates were "taxed" at a roadblock. The best pieces were in them.', 'Three days on mountain roads, and every crate arrived sealed.']],
  volcano: [
    ['☁', 'The gas meter is climbing as the team drops into the crater. The masks are good for sulphur fumes, not for thin air.', 'Go on to the vent', 'Stop at the rim of the hollow', 'They sampled the vent itself. The readings are the best ever taken here.', 'The hollow was full of heavy gas no one could smell. {c} dropped without a sound and was dragged out just in time.', 'They lowered the probe on a line. Good data, and nobody breathing it.'],
    ['📈', 'The seismograph has gone from a flat line to a steady hum. The drill is one hour from the ore vein.', 'Finish the hole', 'Pull out now', 'The hum faded. They hit the vein, and it is rich.', 'The hum became a roar. They ran, and the drill rig is under fresh lava.', 'From the ridge they watched the crater floor crack and glow. The rig was already packed.'],
    ['🧯', 'The rock at the sampling site is hot enough to soften boot soles. The suits are rated for twenty minutes.', 'Stay for a full sample set', 'Ten minutes, then out', 'Nineteen minutes, a full set, and boots that will never be the same.', '{c}\'s suit failed at the knee. Burns, and a long carry down.', 'A short set, clean and usable, and everyone walked down.'],
    ['🌧', 'Rain is falling on the fresh ash slopes above the camp. The streams have turned grey and thick.', 'Stay in the valley camp', 'Move up onto the spur', 'The streams ran grey for a day and stayed in their beds.', 'A wall of mud and boulders came down the valley in the night. The camp is gone; the team just got out.', 'From the spur they heard it go past below them, like a train.'],
    ['🪨', 'The crater is throwing glowing rocks every few minutes. Most land short of the rim path. Most.', 'Run the rim path between bursts', 'Go round the outer flank', 'They timed it well and crossed in two dashes.', 'One burst was bigger. {c}\'s helmet saved a life, and a pack of instruments was flattened.', 'Three hours longer on the flank, out of range.'],
    ['🧪', 'To sample the hottest vent someone must reach in with the long pole and hold a bottle in the jet.', 'Do it by hand', 'Rig the pole on a tripod and step back', 'A steady hand filled every bottle.', 'The jet shifted in a gust and scalded {c}\'s arms through the suit.', 'The tripod was clumsy, and it worked.'],
    ['🚁', 'The helicopter pilot will land inside the crater to lift the samples, if the plume stays clear. Ash in the engine means no flight home.', 'Call the helicopter in', 'Carry the samples to the rim', 'In, loaded and out in four minutes.', 'The wind swung the plume across. The engine choked, and the machine made it only as far as the rim.', 'A hard climb with full packs, and a clean pick-up outside the crater.'],
    ['🌡', 'The crater lake has risen two degrees since morning and changed from green to grey.', 'Take the boat out for samples', 'Sample from the shore', 'The lake samples show metals no one expected.', 'A burst of steam and acid spray from mid-lake. The boat is ruined and {c} has burns.', 'Shore samples told the same story, more quietly.'],
    ['📡', 'The tilt meter on the far flank has stopped sending. It is the one that warns of the ground swelling.', 'Work on without it', 'Send two to repair it', 'The volcano stayed quiet and the work finished early.', 'With no warning, the team was still in the crater when the floor began to lift.', 'A chewed cable. Fixed by noon, and the line was flat.'],
    ['🌋', 'A new crack has opened across the path overnight. It is warm, a hand wide, and hissing.', 'Step over it and go on', 'Mark it and find another way', 'It was only steam. Beyond it was the richest ground of the trip.', 'The crack widened as they crossed. Heat and gas drove them back with singed gear.', 'The detour was dull, cool and safe.'],
    ['😷', 'Fine ash is falling like snow. Filters are clogging in an hour, and there are six spares.', 'Keep everyone working', 'Half the team shelters, in turns', 'They finished before the last filter gave out.', 'By evening {n} of the crew had raw throats and streaming eyes. Work stopped for two days.', 'Slower, with clean lungs all round.'],
    ['🕳', 'A lava tube runs straight under the cone, a ready-made tunnel to the ore. The roof is thin in places.', 'Use the tube', 'Drill from the surface', 'A cool, easy walk to the vein, and ore by the cartload.', 'A roof slab came down behind them. They dug out through a skylight, leaving the cart inside.', 'The surface hole was slower and hit the same vein.']],
  abyss: [
    ['🧊', 'Frost is forming on the inside of the hull and the scrubber that cleans the air is working hard. The crew are yawning.', 'Stay on the bottom', 'Start the ascent', 'They changed the canister, woke up and worked another three hours.', 'Bad air crept up on them. A confused crew dropped the sample basket and barely found the ballast release.', 'The yawns stopped a thousand metres up.'],
    ['⚡', 'A ground-fault alarm is flashing on the main battery. The thrusters still answer.', 'Finish the survey line', 'Shed power and surface', 'A false alarm from a damp connector. The line was finished.', 'The battery died over the wreck. They dropped the weights and rose blind, leaving the robot arm\'s load behind.', 'A slow, dark ascent on reserve power, with everything they had already collected.'],
    ['🕸', 'Old fishing line and cable drape the wreck like cobwebs. The cargo hatch is on the far side of them.', 'Thread through the lines', 'Work round the outside', 'A patient pilot and a clear path. The hatch was open.', 'A thruster wound itself in cable. They cut free after two hours and had no power left to work.', 'The long way found a split in the hull that was easier than the hatch.'],
    ['🪙', 'The basket is full. There is one more chest, and the lift is already at the weight limit for the ascent.', 'Take the chest too', 'Leave it for another dive', 'They rose slowly, heavy and rich.', 'Too heavy to rise. They dumped the whole basket to get off the bottom.', 'A full basket came home. The chest is marked on the chart.'],
    ['🌋', 'Shimmering water ahead: a hot vent field. The sub\'s windows are rated for cold, not for 400 degrees.', 'Cross the vent field', 'Go around', 'They skirted the chimneys and filmed creatures no one has named.', 'A plume washed over the forward window and crazed it. The dive ended there.', 'The detour cost battery, and kept the windows.'],
    ['🎧', 'The surface ship reports a squall and wants the sub up now. The recovery will be rough either way; in two hours it may be impossible.', 'Stay and finish', 'Come up at once', 'The squall passed north. They surfaced into sunshine with full racks.', 'They surfaced into four-metre seas. The sub was smashed against the stern and the samples were lost in the recovery.', 'Up early, wet and bumped, and safely on deck.'],
    ['🦑', 'Something has wrapped an arm around the sample arm and is pulling. The gauge shows real force.', 'Pull back', 'Go limp and wait', 'It let go, leaving a sucker scar the size of a plate. The footage is priceless.', 'The arm tore at the wrist joint. No more sampling this dive.', 'After a minute it lost interest and slid off into the dark.'],
    ['🧭', 'Silt from the thrusters has turned the water to brown fog. The sonar says the wreck is close, and so is the trench wall.', 'Feel forward slowly', 'Sit still until it settles', 'They nosed in gently and found the hull by touch.', 'They found the wall instead. A dented frame, a cracked light and a very quiet crew.', 'Forty minutes of sitting. Then the wreck was simply there.']],
  orbit: [
    ['🧑‍🚀', 'On the spacewalk {c} reports a damp glove and a slow drop in suit pressure. The cargo hatch is two metres away.', 'Open the hatch first', 'Back to the airlock now', 'A minute\'s work. The hatch was open and {c} was inside before the gauge mattered.', 'The leak grew fast. {c} made the airlock with seconds in hand, and the spacewalk is over.', 'A patched glove and a second walk the next day did the job.'],
    ['☢', 'The sun has thrown off a flare. Ground control wants the crew in the shielded core for a day, in the middle of the transfer.', 'Finish the transfer', 'Shelter now', 'The storm was weaker than forecast. The cargo is aboard.', 'The dose alarms went off mid-transfer. The crew are grounded for a year, and the mission ended there.', 'A cramped, dull day behind the water tanks, and clean badges at the end of it.'],
    ['🌬', 'The air scrubber on the dead station has failed, and the crew working there are getting headaches.', 'Keep working in shifts', 'Run a hose from the capsule first', 'Short shifts and deep breaths in the capsule. The work got done.', '{c} fumbled a latch with a thick head and vented a module, and everything loose in it.', 'An hour of plumbing, and air as good as home.'],
    ['🛰', 'Tracking shows a cloud of old debris crossing the orbit in three hours. A burn to dodge it costs fuel meant for the heavy module.', 'Hold the orbit', 'Burn to dodge', 'It passed twelve kilometres off. They never saw it.', 'A fragment the size of a bolt went through a solar wing. Power is down by a third.', 'They watched the cloud go by on radar, far below.'],
    ['🔩', 'The station is slowly tumbling. Docking with it while it turns is possible, and has been done, once.', 'Dock on the tumble', 'Stop the spin first', 'A perfect matching roll. The latch closed with a click.', 'A missed latch and a hard bump. The docking ring is bent and the big modules are out of reach.', 'Half a day of gentle nudges with the thrusters, and it sat still.'],
    ['🧊', 'A coolant line in the old lab is frosted and bulging. Beyond it sits the research rack that pays for the trip.', 'Squeeze past it', 'Bleed the line first', 'Past it, rack unbolted, and back again without a touch.', 'The line burst. Ammonia filled the lab and the crew sealed it for good.', 'A slow hiss into space for an hour, then a safe, clear path.'],
    ['🔥', 'Re-entry day. The landing zone has cross-winds at the limit; the next chance is a day and a half away, on thin supplies.', 'Come down today', 'Wait an orbit and a half', 'A hard landing, the right way up, with everything aboard.', 'The capsule was dragged a mile on its side. The crew walked away; the fragile cargo did not.', 'Thirty-six hungry hours, then a landing in still air.'],
    ['📦', 'The best module is bolted down with fittings no tool aboard matches. The cutting torch would do it, near old fuel lines.', 'Use the torch', 'Take the smaller modules', 'A clean cut, no sparks where they mattered.', 'A pocket of old propellant flashed. Nobody was hurt, and nothing nearby was worth taking afterwards.', 'Three smaller racks, unbolted the proper way.']]
};
for (const k of Object.keys(EXSCN4)) EXSCN[k] = [...(EXSCN[k] || []), ...EXSCN4[k]];
// expeditions far from any town or trail (underwater, in orbit) draw only on their own situations
const EXOWN = { abyss: 1, orbit: 1 };
// ===== EXPEDITIONS, PART TWO (Dec 3): a leader, packed gear, a named crew, rival teams, skill checks at stops and a story in every region. =====
// All of it is optional and additive: a trip sent before this update (no leader, no gear, no rival) plays out exactly as it did.
const EXLEAD = { sci: { ic: '🔬', n: 'Scientist', d: 'Legendary finds are 25% more likely.', leg: 1.25 }, sol: { ic: '🪖', n: 'Soldier', d: 'Disaster is 3 points less likely.', dz: -.03 }, gui: { ic: '🧭', n: 'Guide', d: 'Every gamble is 5 points more likely to pay off.', p: .05 }, hunt: { ic: '💎', n: 'Treasure hunter', d: 'Haul +4%, but disaster is 2 points more likely.', m: 1.04, dz: .02 } };
const EXGEAR = { rope: { ic: '🪢', n: 'Ropes', out: 'The ropes went up and the whole team crossed without a scratch.' }, med: { ic: '🩹', n: 'Medical kit', out: 'The medic patched everyone up and they were moving again within the hour.' }, boom: { ic: '🧨', n: 'Explosives', out: 'One careful charge cleared the way.' }, radio: { ic: '📻', n: 'Radio', out: 'A call to base brought exactly the advice they needed.' }, food: { ic: '🥫', n: 'Extra rations', out: 'With food to spare they could afford to wait for the right moment.' }, lamp: { ic: '🔦', n: 'Floodlights', out: 'The floodlights showed a safe line nobody had seen in the dark.' } };
const EXGEARK = Object.keys(EXGEAR), EXGEARN = 2, EXGEARFX = { m: 1.04, d: -.03 };
const EXRIVALS = ['the Halvorsen Syndicate', 'the Royal Cartographic Society', 'Blackwater Salvage', 'the Aurelian Institute', 'Captain Vane\'s crew', 'the Meridian Company', 'the Sisters of the Compass', 'Drummond & Sons'];
const EXRIVAL = { p: .5, coop: { m: .95, d: -.04 }, sab: { p: .6, m: 1.08, d: .04 } };
const EXSKILL = .08; // a perfect skill check adds this much to the odds of the gamble at that stop
const EXCREWN = 4, EXROLES = ['Surveyor', 'Medic', 'Engineer', 'Scout', 'Quartermaster', 'Navigator', 'Geologist', 'Diver'];
const EXSTORY = {
  caves: { t: 'The First Miner', ch: ['Scratched into the wall is a tally of days and a name: Aldous Rook, the first miner, who went in and never came out.', 'Rook\'s lamp niche and a rusted pick turn up far deeper than anyone thought he reached. He was following something.', 'Behind a wall of crystal lies Rook\'s last camp, and the vein he died guarding. The story of the First Miner is complete.'] },
  ruins: { t: 'The Forgotten Queen', ch: ['A broken stele names a queen whose face was chiselled from every wall. Someone wanted her forgotten.', 'In a hidden archive the team reads her crime: she opened the granaries to the poor in a famine year.', 'Her true tomb, unmarked, is found beneath the granary itself. The story of the Forgotten Queen is complete.'] },
  mountains: { t: 'The Lost Pass', ch: ['An old cairn marks a route that is on no map. Herders say an army once crossed here in a single night.', 'Bronze nails and frozen wagon ruts prove the tale. The pass climbs toward a notch nobody has ever stood in.', 'From the notch the team looks down on a hidden valley and the army\'s abandoned winter camp. The story of the Lost Pass is complete.'] },
  desert: { t: 'The Caravan That Vanished', ch: ['A camel bell, half buried, is stamped with the mark of a caravan that disappeared with a year\'s worth of salt and gold.', 'Wind uncovers a line of stone markers. The caravan master was leading them off the road on purpose.', 'The markers end at a buried well and forty sealed chests. The story of the Vanished Caravan is complete.'] },
  jungle: { t: 'The Serpent King', ch: ['Vines pull away from a carved serpent as long as a city block. Its head points upriver.', 'A second serpent, then a third. Each one is a milestone on a royal road swallowed by the forest.', 'The road ends at a stepped palace where the Serpent King still sits in jade. The story of the Serpent King is complete.'] },
  ocean: { t: 'The Sunken Fleet', ch: ['The divers find a single cannon, far from any charted wreck, stamped with a royal cipher.', 'A trail of ballast stones leads along the seabed. A whole fleet was running from something.', 'Seven hulls lie together in a canyon where a storm put them, holds unbroken. The story of the Sunken Fleet is complete.'] },
  arctic: { t: 'The Station That Went Silent', ch: ['Under the snow is a hut from an expedition the record books say turned back. Its stove is still loaded.', 'A logbook, frozen shut, thaws page by page. They found something in the ice and chose to stay.', 'At the end of their tunnel lies a meteorite the size of a house, and their careful notes. The story of the Silent Station is complete.'] },
  volcano: { t: 'The Forge of the Ancients', ch: ['Steps are cut into the crater wall. People worked here, inside a live volcano, long ago.', 'A gallery of moulds and tongs: a foundry that used the mountain itself as its furnace.', 'In the lowest chamber hangs a bell of black metal no one can name. The story of the Forge is complete.'] },
  abyss: { t: 'The Drowned Flagship', ch: ['Sonar paints a shape too regular to be rock, deeper than any ship should lie.', 'The lights find a gilded sternpost and a name every schoolchild knows. She was never lost in battle at all.', 'In the admiral\'s cabin is his sealed confession and the treasure he stole. The story of the Drowned Flagship is complete.'] },
  orbit: { t: 'The Lost Crew', ch: ['The dead station\'s log has a final entry that mission control never received.', 'Their escape capsule is gone from its cradle. They left, and nobody on the ground ever knew.', 'A beacon, faint and steady, answers from a high parking orbit. The story of the Lost Crew is complete.'] } };
const EXINTRO = {
  caves: ['Lamps lit, the entrance behind them.', 'An hour underground.', 'Dripping water, somewhere ahead.', 'A cold draught from below.', 'The last daylight, far above.', 'Silence, and their own breathing.'],
  ruins: ['Dawn over the dig.', 'Midday, dust in the air.', 'Evening, the trenches in shadow.', 'A cool night under canvas.', 'Morning, the sieves already working.', 'Late afternoon, a hot wind.'],
  volcano: ['Dawn, steam on the rim.', 'Noon, the rock too hot to touch.', 'Dusk, the crater glowing.', 'Night, the ground humming.', 'A sulphur-yellow morning.', 'Afternoon, ash on the wind.'],
  abyss: ['First light, the crane swinging out.', 'Two thousand metres and falling.', 'Black water, lights on.', 'The hull ticking with the pressure.', 'A calm sea above, a long way up.', 'Night on deck, the tether humming.'],
  orbit: ['Sunrise, the sixteenth today.', 'Night side, city lights below.', 'Over the ocean, radio quiet.', 'Day side, visors down.', 'Crossing the terminator.', 'Mission clock: all nominal.'],
  mountains: ['Dawn, with frost on the ropes.', 'Mid-afternoon, thin air.', 'Dusk on the high trail.', 'A grey morning above the tree line.', 'Night camp, wind in the guy lines.', 'Noon, snow glare.'],
  desert: ['Dawn, before the heat.', 'High noon, no shade.', 'Dusk, the sand cooling.', 'A night of bright stars.', 'Mid-morning, wind from the south.', 'Late afternoon, long shadows.'],
  jungle: ['Dawn mist under the canopy.', 'Midday, dripping heat.', 'Dusk, the insects starting up.', 'A night of heavy rain.', 'Morning, howler monkeys overhead.', 'Afternoon, a storm building.'],
  ocean: ['First light, flat calm.', 'Midday, a rising swell.', 'Dusk, gulls following the ship.', 'Night watch, phosphorescence in the wake.', 'Morning, a fresh breeze.', 'Afternoon, the barometer falling.'],
  arctic: ['Morning, minus thirty.', 'Polar noon, low sun.', 'Evening, the ice singing.', 'Night, aurora overhead.', 'A still, bright day.', 'Wind rising from the plateau.'],
};
const EXCREW = ['Okafor', 'Lindqvist', 'Marlowe', 'Tanaka', 'Reyes', 'Dubois', 'Halloran', 'Petrov', 'Nakamura', 'Castellan', 'Abara', 'Voss', 'Iyer', 'Brandt', 'Moreau', 'Quill', 'Sato', 'Ferreira', 'Hale', 'Zielinski'];
// each expedition's own map (800 x 500): where it starts, the goal, and three places it may stop in each third of the way
const EXMAP = {
  caves: { s: [70, 90, 'Cave Mouth'], g: [720, 420, 'The Crystal Hall'], c: [[[190, 170, 'Bat Gallery', 'e'], [215, 75, 'Dry Crawl', 'n'], [175, 265, 'The Squeeze', 'r']], [[385, 250, 'Blind River', 'r'], [405, 130, 'Painted Chamber', 'n'], [355, 360, 'Boulder Choke', 'e']], [[570, 320, 'The Long Drop', 'r'], [590, 200, 'Echo Vault', 'e'], [545, 430, 'Mirror Lake', 'n']]] },
  ruins: { s: [70, 425, 'Dig Camp'], g: [720, 90, 'The Sealed Palace'], c: [[[195, 345, 'Outer Wall', 'e'], [220, 440, 'Potters Quarter', 'n'], [175, 250, 'Collapsed Gate', 'r']], [[380, 265, 'Street of Columns', 'n'], [405, 390, 'The Granary', 'e'], [350, 150, 'Serpent Shrine', 'r']], [[565, 200, 'Royal Road', 'e'], [590, 320, 'The Old Well', 'n'], [540, 90, 'Tomb Stair', 'r']]] },
  volcano: { s: [65, 430, 'Ash Camp'], g: [715, 95, 'The Fire Lake'], c: [[[195, 345, 'Cinder Fields', 'e'], [220, 440, 'Dead Forest', 'n'], [175, 250, 'Steam Vents', 'r']], [[380, 265, 'Glass Slope', 'r'], [405, 390, 'Old Lava Tube', 'n'], [350, 150, 'Sulphur Terraces', 'e']], [[565, 200, 'The Broken Rim', 'r'], [590, 320, 'Crater Shelf', 'e'], [545, 95, 'Devils Stair', 'n']]] },
  abyss: { s: [70, 70, 'Surface Ship'], g: [720, 430, 'The Drowned Fleet'], c: [[[190, 160, 'Twilight Shelf', 'e'], [215, 70, 'Kelp Forest', 'n'], [175, 255, 'The Drop-Off', 'r']], [[385, 250, 'Whale Fall', 'n'], [405, 135, 'Glowing Vents', 'e'], [355, 355, 'Canyon Wall', 'r']], [[570, 320, 'Black Smokers', 'r'], [590, 205, 'Silt Plain', 'e'], [545, 425, 'Kraken Deep', 'n']]] },
  orbit: { s: [80, 430, 'Launch Site'], g: [715, 90, 'Station Meridian'], c: [[[195, 340, 'Max Q', 'r'], [225, 440, 'Coast Phase', 'e'], [175, 245, 'Low Orbit', 'n']], [[380, 265, 'Debris Belt', 'r'], [405, 390, 'Night Side', 'n'], [350, 150, 'Transfer Burn', 'e']], [[565, 200, 'Solar Wing', 'e'], [590, 320, 'Docking Ring', 'r'], [540, 90, 'Lab Module', 'n']]] },
  mountains: { s: [70, 430, 'Base Camp'], g: [715, 85, 'The Iron Crown'], c: [[[200, 330, 'Shepherd\'s Hut', 'e'], [215, 420, 'Lower Moraine', 'n'], [170, 235, 'Raven Tarn', 'r']], [[380, 250, 'Widow\'s Pass', 'r'], [400, 370, 'The Old Workings', 'e'], [345, 150, 'Glacier Tongue', 'n']], [[560, 190, 'Knife Ridge', 'r'], [590, 300, 'Hollow Slope', 'e'], [540, 80, 'Cloud Camp', 'n']]] },
  desert: { s: [65, 410, 'Fort Hadar'], g: [725, 110, 'The Black Basin'], c: [[[195, 340, 'Bitter Wells', 'e'], [210, 440, 'Wadi Sahr', 'n'], [180, 240, 'The Singing Dunes', 'r']], [[385, 270, 'Ruins of Qasr', 'n'], [410, 400, 'Salt Flats', 'e'], [360, 150, 'Red Mesa', 'r']], [[575, 210, 'Camel\'s Rest', 'e'], [595, 330, 'The Glass Field', 'r'], [545, 95, 'Lost Oasis', 'n']]] },
  jungle: { s: [70, 420, 'River Landing'], g: [720, 95, 'Temple of the Serpent'], c: [[[195, 345, 'Mangrove Bend', 'n'], [220, 440, 'Mosquito Flats', 'r'], [175, 250, 'Howler Ridge', 'e']], [[380, 265, 'The Sunken Road', 'e'], [405, 385, 'Blackwater Swamp', 'r'], [350, 150, 'Veil Falls', 'n']], [[565, 200, 'Stone Heads', 'n'], [590, 320, 'Vine Gorge', 'r'], [540, 90, 'Cloud Forest', 'e']]] },
  ocean: { s: [70, 415, 'Home Harbour'], g: [715, 105, 'Wreck of the Santa Aurelia'], c: [[[200, 335, 'Gull Rocks', 'n'], [215, 440, 'The Shallows', 'r'], [180, 235, 'Lighthouse Point', 'e']], [[385, 260, 'Coral Maze', 'n'], [410, 390, 'Doldrum Deep', 'e'], [355, 145, 'Storm Alley', 'r']], [[565, 205, 'Isla Perdida', 'e'], [595, 330, 'The Trench', 'r'], [540, 90, 'Kraken Bank', 'n']]] },
  arctic: { s: [70, 420, 'Supply Port'], g: [720, 95, 'Station Borealis'], c: [[[195, 340, 'Seal Bay', 'e'], [220, 440, 'Pack Ice Edge', 'r'], [175, 245, 'Whalebone Beach', 'n']], [[380, 265, 'Crevasse Field', 'r'], [405, 390, 'The Blue Lake', 'n'], [350, 150, 'Old Depot 12', 'e']], [[565, 200, 'Wind Gate', 'r'], [590, 320, 'Mammoth Bank', 'n'], [540, 90, 'The Plateau', 'e']]] },
};
// Dec 7: five new destinations. `as` borrows another destination's map art on the client; `guild` is the Explorers' Guild rank needed to send one.
Object.assign(EXPEDS, {
  fossil: { n: 'Badlands fossil dig', ic: '🦖', d: 'Dinosaur bones in crumbling cliffs. Museums pay well. Short and cheap.', h: 2, cost: { cash: 1.2e5, food: 60, oil: 20 }, cx: 2, res: 'goods', share: .3, as: 'desert',
    boom: 'a flash flood tore through the quarry', leg: ['Complete tyrant skeleton', 'a whole tyrant lizard with every bone in place'], arts: ['Tyrant Tooth', 'Feathered Wing Fossil'],
    ev: [['A huge bone is sticking out of a cliff that is already cracking.', 'Dig it out now', 'Brace the cliff first'], ['Storm clouds are building over the badlands.', 'Keep digging', 'Cover the quarry and wait']] },
  reef: { n: 'Shipwreck reef dive', ic: '🐠', d: 'A coral reef that has sunk ships for 500 years: cannons, coins and sharks. Needs a coastal province.', h: 4, cost: { cash: 3.2e5, food: 100, oil: 120 }, cx: 4, res: 'cash', share: 0, coast: true, as: 'ocean',
    boom: 'a hurricane drove the dive boat onto the reef', leg: ['The admiral\'s strongbox', 'an iron strongbox full of gold doubloons'], arts: ['Coral-Crusted Astrolabe', 'Silver Bell of the San Miguel'],
    ev: [['A wreck lies on the far side of a shark feeding ground.', 'Dive past the sharks', 'Work the near wreck'], ['The tide is turning fast.', 'One more dive', 'Haul up and wait']] },
  steppe: { n: 'Steppe tomb hunt', ic: '🐎', d: 'Ride across the endless steppe after a conqueror\'s lost tomb: gold, horses and raiders.', h: 7, cost: { cash: 7e5, food: 300, oil: 120 }, cx: 7, res: 'cash', share: 0, as: 'mountains',
    boom: 'raiders scattered the caravan in the night', leg: ['The Khan\'s tomb', 'the Great Khan\'s burial chamber, his treasure piled around him'], arts: ['Golden Horse Bridle', 'Seal of the Endless Sky'],
    ev: [['Fresh hoofprints circle the camp: raiders.', 'Ride them down', 'Break camp and move'], ['A shaman offers to read the way to the tomb, for a price.', 'Pay the shaman', 'Trust the maps']] },
  atlantis: { n: 'Sunken city dive', ic: '🔱', d: 'A city that sank beneath the sea in a single night, with its machines still inside. Needs a coastal province and Guild rank 2.', h: 12, cost: { cash: 1.5e6, food: 300, oil: 500 }, cx: 15, res: 'tech', share: .3, coast: true, guild: 2, as: 'abyss',
    boom: 'the city\'s last tower collapsed on the divers', leg: ['The Engine of the Tides', 'a working machine that draws power from the tides'], arts: ['Orichalcum Tablet', 'Crown of the Sea King'],
    ev: [['A sealed door glows faintly from the inside.', 'Force it open', 'Map it and move on'], ['The current is pulling the divers toward a dark plaza.', 'Ride the current', 'Fight back to the boat']] },
  moon: { n: 'Lunar expedition', ic: '🌙', d: 'Land a crew on the Moon and bring back what is up there. The longest and most expensive trip in the world. Needs Guild rank 3.', h: 36, cost: { cash: 5e6, food: 500, oil: 2000 }, cx: 45, res: 'tech', share: .3, guild: 3, as: 'orbit',
    boom: 'the lander broke apart on the surface', leg: ['The Silent Beacon', 'an ancient beacon buried under the lunar dust, still transmitting'], arts: ['Moon Glass Sphere', 'Footprint Cast of the First Landing'],
    ev: [['A crater wall hides a cave that never sees the sun.', 'Drive the rover in', 'Stay in the sunlight'], ['A solar storm is coming.', 'Finish the drill', 'Shelter in the lander']] }
});
Object.assign(EXSCN, {
  fossil: [
    ['🦴', 'A thigh bone the size of a man is sticking out of a crumbling cliff.', 'Dig it out now', 'Brace the cliff first', 'It came out whole. The museum men cheered.', 'The cliff slumped and cracked the bone in three places.', 'Slow work, but the bone is safe in its plaster jacket.'],
    ['🌩', 'Lightning is walking across the badlands toward the quarry.', 'Keep digging', 'Cover up and shelter', 'The storm passed to the north. A full day of work done.', 'A strike hit the ridge. Tools scattered and {n} of the crew are shaken.', 'They lost an afternoon, and kept everyone safe.'],
    ['🤠', 'A rancher says the bones on his land are his, and wants a cut.', 'Ignore him', 'Pay him a share', 'He shrugged and rode off. No more trouble.', 'He came back with the sheriff. The best block was seized.', 'He took his share and showed them a second bone bed.', ['Hire his sons as diggers', 'His sons dug like demons and the rancher became a friend.']],
    ['🪶', '{c} thinks the rock shows feathers around the bones. Splitting it could ruin the slab.', 'Split the slab', 'Ship the whole block', 'Feathers, clear as day. A scientific sensation.', 'The slab shattered along the wrong line.', 'The whole block went home on a flatbed, to be opened by experts.'],
    ['🚧', 'A rival museum has a dig two ridges over and is poaching diggers.', 'Outbid them', 'Let them go', 'Your crew stayed, and two of theirs came over.', 'A bidding war. You paid double and still lost {n} diggers.', 'A smaller crew, but a loyal one.']
  ],
  reef: [
    ['🦈', 'Sharks are circling over the best wreck on the reef.', 'Dive anyway', 'Wait for them to move on', 'The sharks kept their distance. Silver coins by the bucket.', 'A shark bumped {c} hard. The dive was called off for the day.', 'They waited an hour and the sharks drifted off.', ['Use a shark cage', 'Inside the cage, the divers worked the wreck in comfort.']],
    ['💣', 'A cannon lies on top of a powder magazine. It could still be live.', 'Lift the cannon', 'Leave the magazine alone', 'A bronze cannon with a royal crest. A museum piece.', 'Old powder flashed in the water. Nobody was killed, but the site is wrecked.', 'They logged the cannon and dived elsewhere.'],
    ['🪸', 'The coins are cemented into living coral.', 'Break the coral', 'Cut around it carefully', 'Coins spilled out by the handful.', 'The coral shattered and took half the coins down a crack.', 'Slow, careful work. Every coin saved.'],
    ['⛈', 'A squall is coming across the reef with divers still down.', 'Finish the dive', 'Recall everyone now', 'They surfaced as the squall hit, arms full.', 'The boat dragged its anchor. Gear was lost on the coral.', 'Everyone was aboard before the first drop of rain.'],
    ['🏴‍☠️', 'An old chart shows a second wreck in a channel nobody dives.', 'Go and look', 'Stick to the known wrecks', 'An untouched wreck, her cargo still in the hold.', 'The channel current swept the divers off the reef. A long swim home.', 'The known wrecks gave a steady haul.'],
    ['🐙', '{c} spotted a giant octopus living in a chest on the sea floor.', 'Evict it', 'Leave it be', 'The octopus left in a huff. The chest held jewels.', 'It fought back and ink clouded the whole site for a day.', 'They named it and left it in peace.']
  ],
  steppe: [
    ['🐎', 'Raiders are shadowing the caravan from the ridgeline.', 'Ride at them', 'Close up and keep moving', 'The raiders fled. They even left a spare horse.', 'An ambush. {n} horses and their loads were lost.', 'A tense day, but the caravan was never attacked.'],
    ['⛺', 'A nomad clan invites the expedition to a feast.', 'Accept', 'Politely decline', 'The elders told stories of where the Khan was buried.', 'Too much fermented mare\'s milk. The crew lost a day.', 'They rode on with full packs and clear heads.'],
    ['🦅', 'An eagle hunter says he knows a valley no outsider has seen.', 'Follow him', 'Keep to the route', 'The valley held burial mounds older than the Khan.', 'The valley was a dead end. Two days lost.', 'They kept to the route and made good time.', ['Pay him to scout ahead', 'His eagle found the way, and the hunter kept them out of trouble.']],
    ['🌪', 'A dust storm is rolling across the grassland.', 'Ride through it', 'Make a wall of carts', 'They broke through and found the storm had uncovered stone markers.', 'The storm scattered the horses. Half a day rounding them up.', 'The cart wall held. Everyone waited it out.'],
    ['🗿', 'A stone warrior stands alone on the plain, its face turned east.', 'Dig at its feet', 'Sketch it and ride on', 'Under it: a bronze box with a map scratched inside the lid.', 'The statue toppled. The local herders are furious.', 'A fine drawing for the journal.']
  ],
  atlantis: [
    ['🏛', 'A temple door, carved with waves, is still sealed after thousands of years.', 'Force it open', 'Photograph it and move on', 'Inside: a hall of bronze machines, still dry.', 'The sea rushed in and swept the divers back out.', 'The photographs alone will make the papers.'],
    ['⚡', 'A crystal in the main plaza is giving off a faint hum.', 'Bring it up', 'Measure it from a distance', 'It still holds a charge. The scientists are stunned.', 'It shattered on the way up. Shards everywhere.', 'Hours of readings. Good data, no prize.'],
    ['🌀', 'A whirlpool has opened over the city\'s harbour.', 'Dive through the eye', 'Wait for it to close', 'They reached the harbour vaults first.', 'The whirlpool spun the submersible around. {n} of the crew are hurt.', 'It closed by evening. A day lost.'],
    ['🐋', 'A pod of whales is passing over the dive site.', 'Keep working', 'Pause until they pass', 'The whales passed by without a care.', 'A calf bumped the dive line. Gear was lost.', 'The crew watched the whales pass. Nobody complained.'],
    ['📜', '{c} found a wall of writing that seems to be a map of the whole city.', 'Copy it fast', 'Take the time to do it right', 'Rough copy, but it showed the way to the treasury.', 'Rushed work. Half of it is wrong.', 'A perfect copy. It will guide every dive from now on.', ['Call in a language expert', 'The expert read the map aloud like a menu.']],
    ['🦑', 'Something huge moves in the shadows of the palace.', 'Go in with lights', 'Stay out of the palace', 'Only an old giant squid. The palace held a royal treasure.', 'The lights scared it and it took the cameras with it.', 'They kept to the open streets.']
  ],
  moon: [
    ['🌑', 'A cave in the crater wall has never seen sunlight. There may be ice inside.', 'Drive the rover in', 'Stay in the sunlight', 'Ice! Enough water for a lunar base.', 'The rover lost power in the dark. A long walk back.', 'They sampled the rim instead. Good dust, no ice.'],
    ['☀', 'A solar storm is coming. The crew has six hours.', 'Finish the drilling', 'Shelter in the lander', 'The core sample came up as the storm hit.', 'Radiation alarms. The crew got a dose they will feel for weeks.', 'Safe in the lander, cards and freeze-dried ice cream.'],
    ['🛰', 'An old robot lander sits on the ridge, its solar panels still bright.', 'Salvage it', 'Leave the history alone', 'The old probe\'s data recorder was intact.', 'A panel snapped and cut a glove. A scary hour.', 'They left the old lander in peace and took a photo.'],
    ['🕳', 'The rover is perched on the edge of a fresh crater. The bottom glitters.', 'Rappel down', 'Grab samples from the edge', 'A crater floor full of glass beads and metal.', 'The rope frayed on the sharp rock. {c} barely made it out.', 'Edge samples only. Safe and solid.'],
    ['📡', 'Mission control is getting a strange signal from under the dust.', 'Dig for it', 'Report it and keep to the plan', 'A buried object, very old and not of this world.', 'Hours of digging. The signal faded and they found nothing.', 'Mission control logged it for the next crew.', ['Use the ground radar', 'The radar found it in minutes. They dug straight down to it.']],
    ['⛽', 'Fuel is lower than planned. One more trip across the plain is possible.', 'Make the trip', 'Start packing for home', 'The far side of the plain had the richest rocks yet.', 'They made it back on fumes, empty-handed.', 'An early, comfortable launch home.']
  ]
});
Object.assign(EXOWN, { reef: 1, atlantis: 1, moon: 1 });
Object.assign(EXSTORY, {
  fossil: { t: 'The Bone Wars', ch: ['A rusted pick is buried in the rock with initials on it: a famous fossil hunter who vanished in the 1880s.', 'His field notes, in a tin box, describe a skeleton he hid from a rival.', 'Under a false rockfall lies his secret: the skeleton he died protecting.'] },
  reef: { t: 'The Treasure Fleet', ch: ['A cannon on the reef carries the crest of a treasure fleet that sailed in 1715.', 'The ship\'s bell is found. Its log says the captain cut loose the treasure ship on purpose.', 'The treasure ship lies in a sand channel, right where the captain hid it.'] },
  steppe: { t: 'The Khan\'s Last Ride', ch: ['A herder shows the team an arrowhead marked with the Khan\'s own seal.', 'A ring of stone horses circles an empty valley. It was a decoy.', 'The real tomb lies under a river that was turned aside to hide it.'] },
  atlantis: { t: 'The City Beneath the Waves', ch: ['A statue with blue eyes of glass looks up from the sand.', 'A library of metal sheets explains why the city fell: they built too big an engine.', 'The engine still sits at the heart of the city, waiting.'] },
  moon: { t: 'The Silent Beacon', ch: ['Instruments pick up a regular pulse coming from under the dust.', 'A line of strange stones points toward the far side of the crater.', 'The beacon is uncovered. It has been calling for a very long time.'] }
});
Object.assign(EXINTRO, {
  fossil: ['Dawn over the badlands.', 'Noon, the rock too bright to look at.', 'Evening, the cliffs turning red.', 'A cold night, coyotes calling.', 'Morning, plaster drying in the sun.', 'Afternoon, wind in the sagebrush.'],
  reef: ['Flat calm, perfect visibility.', 'Midday, the water like glass.', 'Late afternoon, a light chop.', 'Morning, dolphins at the bow.', 'Dusk, the last dive of the day.', 'A grey sky, a rising swell.'],
  steppe: ['Dawn on the endless grass.', 'Noon, the sky enormous.', 'Dusk, smoke from a nomad camp.', 'A night of a thousand stars.', 'Morning, frost on the saddles.', 'Afternoon, wind across the plain.'],
  atlantis: ['The boat over the drowned city.', 'Thirty metres down, columns in the gloom.', 'The lights on the marble streets.', 'A calm sea above.', 'Night dive, the city glowing green.', 'Morning, the crane swinging out.'],
  moon: ['Lunar morning, long black shadows.', 'Earthrise over the crater.', 'Noon, the dust blinding white.', 'A quiet shift in the lander.', 'The rover humming over grey hills.', 'Mission clock: day four.']
});
{ const as = (b, s, g, nm) => { const B = EXMAP[b]; let i = 0; return { s: [B.s[0], B.s[1], s], g: [B.g[0], B.g[1], g], c: B.c.map(L => L.map(p => [p[0], p[1], nm[i++] || p[2], p[3]])) }; };
  Object.assign(EXMAP, {
    fossil: as('desert', 'Ranch Camp', 'The Bone Cliff', ['Coyote Wash', 'Red Mesa', 'Rattlesnake Gully', 'The Hoodoos', 'Dry Lake', 'Thunder Ridge', 'Turtle Butte', 'The Ash Bed', 'Crumbling Bluffs']),
    reef: as('ocean', 'Dive Boat', 'The Galleon Bed', ['Turtle Cay', 'Coral Gardens', 'Shark Alley', 'The Wall', 'Cannon Shoal', 'Blue Hole', 'Anchor Flats', 'Breaker Line', 'Devil\'s Teeth']),
    steppe: as('mountains', 'Trading Post', 'The Khan\'s Valley', ['Nomad Camp', 'Salt River', 'Wolf Hills', 'Stone Warriors', 'Eagle Rock', 'The Dry Ford', 'Horse Lake', 'Burial Mounds', 'The Black Gorge']),
    atlantis: as('abyss', 'Dive Ship', 'The Temple of Tides', ['Outer Wall', 'Sunken Harbour', 'The Drop Gate', 'Street of Statues', 'Glowing Baths', 'The Broken Aqueduct', 'Palace Steps', 'The Library', 'The Pit']),
    moon: as('orbit', 'Launch Site', 'Shackleton Crater', ['Max Q', 'Coast Phase', 'Lunar Transfer', 'Descent Burn', 'Sea of Tranquillity', 'Boulder Field', 'Crater Rim', 'Lava Tube', 'Dark Side'])
  }); }
// Dec 7 (later): seven more destinations
Object.assign(EXPEDS, {
  island: { n: 'Hidden island landing', ic: '🏝', d: 'A green island that is on no chart: coconuts, pearls and an old castaway camp. Needs a coastal province.', h: 2, cost: { cash: 1.2e5, food: 60, oil: 40 }, cx: 2, res: 'goods', share: .3, coast: true, as: 'jungle',
    boom: 'a reef tore open the landing boats', leg: ['The castaway\'s hoard', 'a sea chest buried by a castaway two hundred years ago'], arts: ['Castaway\'s Spyglass', 'Black Pearl Necklace'],
    ev: [['A cave on the cliff is only reachable at low tide.', 'Go in now', 'Wait for the next low tide'], ['Smoke is rising from the far side of the island.', 'Go and look', 'Stay by the boats']] },
  outback: { n: 'Outback gold rush', ic: '🦘', d: 'Red desert, dry creeks and gold nuggets the size of a fist, if the heat does not get you first.', h: 3, cost: { cash: 2.5e5, food: 160, oil: 60 }, cx: 3, res: 'cash', share: 0, as: 'desert',
    boom: 'a bushfire swept through the diggings', leg: ['The Welcome Stranger', 'a gold nugget bigger than a man\'s head'], arts: ['Golden Boomerang', 'Prospector\'s Lucky Pan'],
    ev: [['A dry creek bed glitters after the rain.', 'Pan it all', 'Mark a claim and move on'], ['The water truck has a slow leak.', 'Push on', 'Head back to the station']] },
  angkor: { n: 'Lost jungle temples', ic: '🛕', d: 'Stone faces in the roots of giant trees: a temple city swallowed by the forest.', h: 6, cost: { cash: 5e5, food: 260, oil: 90 }, cx: 6, res: 'goods', share: .3, as: 'jungle',
    boom: 'a temple tower collapsed on the camp', leg: ['The Golden Buddha', 'a solid gold statue hidden in a sealed sanctuary'], arts: ['Smiling Stone Face', 'Lotus Crown'],
    ev: [['Tree roots have split a sealed sanctuary wall.', 'Squeeze through', 'Clear the roots slowly'], ['The monsoon is a week early.', 'Keep working', 'Cover the dig and wait']] },
  tunguska: { n: 'Tunguska crater', ic: '☄', d: 'Where a fireball flattened a forest the size of a city. Something came down here, and it is still in the ground.', h: 8, cost: { cash: 8e5, food: 300, oil: 200 }, cx: 9, res: 'tech', share: .3, as: 'arctic',
    boom: 'the bog swallowed the drilling rig', leg: ['The star stone', 'a fragment of the object that fell from the sky'], arts: ['Melted Glass Pebble', 'Compass That Points Down'],
    ev: [['The compass needles are spinning near a strange mound.', 'Dig into it', 'Map it from a distance'], ['Mosquito swarms are driving the crew mad.', 'Work through it', 'Move camp to the hills']] },
  everest: { n: 'Roof of the world', ic: '🏔', d: 'Climb the highest mountain on Earth after a lost climbing party and a monastery hidden above the clouds.', h: 10, cost: { cash: 1e6, food: 300, oil: 150 }, cx: 11, res: 'steel', share: .3, as: 'mountains',
    boom: 'an avalanche swept the high camp away', leg: ['The cloud monastery', 'a monastery above the clouds, its vaults full of treasure'], arts: ['Prayer Wheel of the High Pass', 'Ice Axe of the Lost Party'],
    ev: [['The weather window is closing fast.', 'Go for the summit', 'Turn back to camp'], ['A climber from another team has collapsed.', 'Carry him down', 'Leave him with supplies']] },
  antarctic: { n: 'South Pole traverse', ic: '🐧', d: 'Cross the frozen continent to a research base that went silent. Needs Guild rank 1.', h: 14, cost: { cash: 1.4e6, food: 400, oil: 450 }, cx: 16, res: 'tech', share: .3, guild: 1, as: 'arctic',
    boom: 'a crevasse swallowed the snow tractors', leg: ['The lake under the ice', 'a warm lake under the ice sheet, full of unknown life'], arts: ['Emperor Penguin Totem', 'Frozen Expedition Flag'],
    ev: [['A snow bridge spans a crevasse on the shortest route.', 'Drive across', 'Go round it'], ['Katabatic winds are coming off the plateau.', 'Keep moving', 'Dig in and wait']] },
  mars: { n: 'Mars mission', ic: '🔴', d: 'Seven months there, a few weeks on the red planet, and home. The greatest journey ever. Needs Guild rank 4.', h: 48, cost: { cash: 8e6, food: 800, oil: 3000 }, cx: 60, res: 'tech', share: .3, guild: 4, as: 'orbit',
    boom: 'the landing rockets failed in the thin air', leg: ['The ancient riverbed', 'fossils in a dry riverbed: proof of life on Mars'], arts: ['Red Dust Phial', 'Olympus Mons Stone'],
    ev: [['A dust storm is covering half the planet.', 'Keep exploring', 'Seal the habitat'], ['The rover has found a cave on the canyon wall.', 'Drive inside', 'Photograph it']] }
});
Object.assign(EXSCN, {
  island: [
    ['🥥', 'The castaway camp has a hand-drawn map nailed to a palm tree.', 'Follow the map', 'Search the beach first', 'The map led straight to a buried barrel of trade goods.', 'The map led into a swamp. {n} of the crew came back covered in leeches.', 'The beach gave up shells, rope and an old bottle.'],
    ['🦀', 'Giant coconut crabs have taken over the supply tent.', 'Chase them out', 'Move camp', 'Crab dinner for everyone, and the tent is yours again.', 'A crab took {c}\'s finger nearly off. Tempers are short.', 'A new camp up the beach, and peace with the crabs.'],
    ['🌊', 'A lagoon inside the reef is full of oyster beds.', 'Dive for pearls', 'Fish for dinner instead', 'Three black pearls in the first hour.', 'A stonefish sting. The diving is over for the day.', 'A fine fish supper on the sand.'],
    ['🗿', 'Carved stones stand in a ring at the top of the island.', 'Dig in the middle', 'Leave them be', 'A stone box full of carved jade.', 'The ring was a burial site. The crew is spooked.', 'They sketched the stones and moved on.', ['Bring offerings first', 'They left gifts at each stone. The island seemed to welcome them.']]
  ],
  outback: [
    ['🌡', 'It is 48 degrees and the diggers want to rest until dark.', 'Keep digging', 'Rest until dark', 'They hit a pocket of nuggets before lunch.', 'Two diggers collapsed from the heat.', 'A night dig by lantern light. Cool and steady.'],
    ['🐍', 'A brown snake is curled up in the best trench.', 'Move it with a stick', 'Dig a new trench', 'It slithered off. The trench gave up a fat nugget.', 'It struck. {c} needed the flying doctor.', 'A fresh trench, and a fair day\'s gold.'],
    ['🚙', 'An old prospector offers to sell his secret claim.', 'Buy it', 'Keep your money', 'The secret claim was real. Gold in every pan.', 'The claim was salted with a few nuggets. Nothing more.', 'Your own claim did fine.', ['Hire him as a guide', 'He knew every gully for fifty miles.']],
    ['⛈', 'A storm is coming. Flash floods fill these creeks in minutes.', 'Work the creek', 'Climb to high ground', 'They panned the creek just before the water came.', 'The flood took the sluice and half the gear.', 'They watched the flood roll past from the ridge.']
  ],
  angkor: [
    ['🌳', 'A giant fig tree is growing straight through a temple roof.', 'Climb into the roof', 'Search the ground floor', 'A hidden room under the roof, untouched for centuries.', 'A roof stone gave way. {c} fell and broke an arm.', 'The ground floor held carvings and a few small relics.'],
    ['🐒', 'Temple monkeys have stolen the survey camera.', 'Chase them', 'Trade them bananas', 'They dropped the camera in a hidden courtyard.', 'The chase ended in a thorn bush.', 'A fair trade. The camera came back, a little sticky.'],
    ['🛕', 'A causeway leads across a flooded moat to the inner temple.', 'Wade across', 'Build a raft', 'Waist-deep water, then the inner temple.', 'Leeches and a lost toolbox.', 'The raft took a day, and kept everyone dry.'],
    ['🔔', 'A bronze bell hangs in the central tower. Locals say ringing it is bad luck.', 'Ring it', 'Leave it silent', 'It rang, and a hidden door slid open.', 'The workers walked off the job in fright.', 'The bell stayed silent and the workers stayed happy.', ['Ask the village elder', 'The elder rang it himself, and blessed the dig.']]
  ],
  tunguska: [
    ['🧭', 'Every compass on site points at a low mound in the bog.', 'Dig into the mound', 'Survey around it', 'A fused lump of strange metal.', 'The bog flooded the pit and swallowed a pump.', 'A careful map of the strange field.'],
    ['🌲', 'Fallen trees lie in rings pointing away from the centre.', 'Head to the centre', 'Work the outer ring', 'The centre held glassy beads found nowhere else on Earth.', 'The centre was a sinkhole. The tractor is stuck.', 'Steady sampling in the outer ring.'],
    ['🦟', 'The mosquitoes are unbearable and the crew wants to leave.', 'Push on', 'Light smoke fires and rest', 'They worked through it and found the best samples yet.', 'Two crew left for the city in the night.', 'Smoky, but bearable. Work carried on.'],
    ['⚡', '{c} reports a faint glow over the bog at night.', 'Investigate in the dark', 'Wait for daylight', 'A pocket of glowing minerals. The scientists are amazed.', 'Someone fell into a bog hole in the dark.', 'In daylight they found nothing, but logged the glow.', ['Bring the night cameras', 'The cameras caught it clearly, and led them straight to the spot.']]
  ],
  everest: [
    ['🧗', 'The fixed ropes on the icefall are old and frayed.', 'Climb them anyway', 'Lay new ropes', 'The ropes held. A day saved.', 'A rope snapped. {c} slid fifty metres before the next anchor held.', 'New ropes took a day, and everyone felt safer.'],
    ['🌬', 'The jet stream is roaring over the summit ridge.', 'Go for it', 'Wait at high camp', 'They timed it perfectly between gusts.', 'Frostbite. Two climbers are going down.', 'A cold wait, but the wind dropped by morning.'],
    ['🙏', 'Monks at the monastery offer a blessing before the climb, if the team waits a day.', 'Skip it and climb', 'Wait for the blessing', 'They gained a day and the weather held.', 'The weather turned. The porters blame the missed blessing.', 'A blessing and a rest day. Morale is high.'],
    ['⛺', 'An old tent is half-buried in the snow at 8,000 metres.', 'Dig it out', 'Mark it and climb on', 'Inside: the lost party\'s diary and their camera.', 'Hours of digging at altitude. Everyone is exhausted.', 'They marked it for the next team.', ['Use bottled oxygen', 'With oxygen they dug it out in an hour.']]
  ],
  antarctic: [
    ['🐧', 'A huge emperor penguin colony blocks the easy route.', 'Drive through slowly', 'Go round it', 'The penguins barely looked up. Lovely photos.', 'The tractors spooked the colony. The base radioed a complaint.', 'A long way round, and the penguins in peace.'],
    ['❄', 'A whiteout. You cannot see your own hand.', 'Keep driving on GPS', 'Stop and wait', 'The GPS held true. Two days gained.', 'A tractor drove into a snowdrift and broke an axle.', 'They waited in the cabins. Cards, tea and a long sleep.'],
    ['📻', 'The silent base answers the radio with three short clicks.', 'Head straight there', 'Keep to the planned route', 'The base crew was alive, cut off by a broken radio. They shared everything.', 'The shortcut ran into a crevasse field.', 'They kept to the route and arrived a day later.'],
    ['🧊', 'Ice cores from here could be a million years old, but drilling takes the spare fuel.', 'Drill', 'Save the fuel', 'A million years of climate in one core.', 'Fuel ran short on the way home. A cold, slow return.', 'They kept the fuel and drilled a shallower core.', ['Call in a supply flight', 'The plane brought fuel, and the drill went deep.']]
  ],
  mars: [
    ['🌪', 'A dust devil a kilometre tall is crossing the landing zone.', 'Drive out to study it', 'Stay in the habitat', 'Amazing data, and the rover\'s panels came back clean.', 'The rover was knocked over. Hours of repairs.', 'They watched it from the window. Safe.'],
    ['💧', 'The radar shows ice under a crater floor.', 'Drill down to it', 'Log it for the next mission', 'Water! Mars has a drinkable future.', 'The drill bit snapped deep in the rock.', 'Logged and mapped for the next crew.'],
    ['🏜', 'A canyon wall shows layered rock from an ancient lake.', 'Rappel down the wall', 'Sample the boulders below', 'Fossil-like shapes in the layers. Huge news.', 'A rock fall nearly hit {c}. The climb was called off.', 'The boulders gave good samples.'],
    ['☢', 'A solar flare is coming. The crew has two hours.', 'Finish the experiment', 'Shelter now', 'The experiment finished just as the flare hit.', 'Radiation alarms. The doctor is worried.', 'Safe in the shelter with a movie.'],
    ['🛰', 'An old Mars rover sits on a ridge, its wheels worn through.', 'Visit it', 'Keep to your own work', 'A moment of history, and its old data drive.', 'The detour drained the batteries. A cold night.', 'A wave from a distance, and back to work.'],
    ['🚀', 'The return window opens a day early. Leaving now cuts the trip short.', 'Stay the full time', 'Leave early', 'One more day of discovery, and a perfect launch.', 'The window narrowed. A hard launch and a rough ride home.', 'An early, gentle launch home.', ['Burn extra fuel to stay', 'Extra fuel bought one more day of exploring.']]
  ]
});
Object.assign(EXOWN, { mars: 1 });
Object.assign(EXSTORY, {
  island: { t: 'The Castaway', ch: ['A sun-bleached journal in the castaway camp: a sailor marooned in 1791.', 'His notes tell of a cave he found on a stormy night, and what he hid in it.', 'The cave holds his sea chest, and his last letter home.'] },
  outback: { t: 'The Lost Reef of Gold', ch: ['A rusty tin holds a map of a gold reef, signed by a prospector who never came back.', 'His campfire and cart are found by a dry lake, exactly where the map said.', 'The reef is real: a wall of quartz shot through with gold.'] },
  angkor: { t: 'The King\'s Last Temple', ch: ['A carving shows a king carrying a golden statue into the forest.', 'A road of stone faces leads deep into the jungle.', 'At its end, a sealed sanctuary and the golden statue.'] },
  tunguska: { t: 'The Fire in the Sky', ch: ['An old hunter\'s diary describes a second sun and a wind that knocked down the forest.', 'A scientist\'s lost camp holds notes on a stone that hums.', 'The stone is found, deep in the bog, still warm.'] },
  everest: { t: 'The Lost Party', ch: ['A frozen oxygen tank carries the name of a team lost in 1924.', 'Their diary says they reached the top, and saw something on the far side.', 'On the far side, a monastery above the clouds, and the climbers\' final camp.'] },
  antarctic: { t: 'The Silent Base', ch: ['The base\'s last message mentions a lake under the ice.', 'A trail of flags leads from the base toward the deep interior.', 'Under the ice, the lake, and the crew\'s greatest discovery.'] },
  mars: { t: 'Life on Mars', ch: ['The rover finds smooth stones, rounded by water long ago.', 'A dry riverbed winds toward a crater lake that vanished a billion years ago.', 'In the lake bed: fossils. We are not alone, and never were.'] }
});
Object.assign(EXINTRO, {
  island: ['Dawn, the surf rolling in.', 'Noon, white sand burning hot.', 'Dusk, parrots heading home.', 'A night of crashing waves.', 'Morning, crabs everywhere.', 'Afternoon, a cooling breeze.'],
  outback: ['Dawn, kangaroos on the plain.', 'Noon, the air shimmering.', 'Dusk, the red rocks glowing.', 'A night under the Milky Way.', 'Morning, flies already busy.', 'Afternoon, a willy-willy dancing past.'],
  angkor: ['Dawn mist over the moat.', 'Noon, cicadas screaming.', 'Dusk, bats leaving the towers.', 'A warm night of rain.', 'Morning, monkeys on the walls.', 'Afternoon, thunder in the hills.'],
  tunguska: ['Grey dawn over the taiga.', 'Noon, clouds of midges.', 'Dusk, the dead trees like bones.', 'A white night that never gets dark.', 'Morning, mist on the bog.', 'Afternoon, wind in the larches.'],
  everest: ['Dawn, prayer flags snapping.', 'Noon, blinding snow glare.', 'Dusk, the summit turning gold.', 'Night, minus forty.', 'Morning, the porters singing.', 'Afternoon, a plume off the summit.'],
  antarctic: ['Endless daylight.', 'The sun circling low.', 'The tractors roaring.', 'Minus fifty-five.', 'A blue sky and a white world.', 'Wind off the plateau.'],
  mars: ['Sol 1, a butterscotch sky.', 'Noon on Mars, minus twenty.', 'A blue Martian sunset.', 'Night, two moons overhead.', 'Morning, frost on the rover.', 'Sol 19, the dust settling.']
});
{ const as = (b, s, g, nm) => { const B = EXMAP[b]; let i = 0; return { s: [B.s[0], B.s[1], s], g: [B.g[0], B.g[1], g], c: B.c.map(L => L.map(p => [p[0], p[1], nm[i++] || p[2], p[3]])) }; };
  Object.assign(EXMAP, {
    island: as('jungle', 'Landing Beach', 'Castaway Cove', ['Palm Point', 'The Lagoon', 'Crab Flats', 'Waterfall Pool', 'Bamboo Thicket', 'Black Rocks', 'Parrot Cliffs', 'Stone Ring', 'The Blowhole']),
    outback: as('desert', 'Cattle Station', 'The Golden Reef', ['Dingo Creek', 'Red Gully', 'Termite Plain', 'Dry Lake', 'Ghost Town', 'Snake Ridge', 'Old Well', 'Opal Fields', 'Devil\'s Marbles']),
    angkor: as('jungle', 'River Village', 'The Golden Sanctuary', ['Lotus Pond', 'Monkey Gate', 'Leech Marsh', 'Road of Faces', 'Fig Tree Temple', 'The Flooded Moat', 'Elephant Terrace', 'The Library', 'Collapsed Tower']),
    tunguska: as('arctic', 'Railway Halt', 'The Epicentre', ['Hunter\'s Hut', 'Larch Forest', 'The Bog', 'Fallen Ring', 'Dead River', 'Mosquito Hollow', 'The Glow', 'Scientist\'s Camp', 'The Sinkhole']),
    everest: as('mountains', 'Base Camp', 'The Cloud Monastery', ['Tea House', 'Prayer Wall', 'The Icefall', 'Camp Two', 'The Yellow Band', 'Lhotse Face', 'South Col', 'Hillary Step', 'The Death Zone']),
    antarctic: as('arctic', 'Coastal Base', 'Lake Vostok', ['Penguin Bay', 'Ice Shelf Edge', 'Crevasse Field', 'Nunatak', 'The Plateau', 'Sastrugi Fields', 'Silent Base', 'Flag Trail', 'Pole of Cold']),
    mars: as('orbit', 'Launch Site', 'Jezero Crater', ['Max Q', 'Earth Orbit', 'Trans-Mars Burn', 'Deep Space', 'Solar Storm Belt', 'Mars Approach', 'Valles Marineris', 'Olympus Foothills', 'Dust Basin'])
  }); }
// ----- Dec 7: roles on a joint trip, rare golden stops, night trips and the weekly world expedition -----
const EXJROLE = {
  med: { ic: '🩺', n: 'Medic', d: 'A gamble that backfires hurts no one, and a lost trip costs half the troops.' },
  scout: { ic: '🔭', n: 'Scout', d: 'Scouts ahead: the party sees each stop\'s situation one stop early.' },
  eng: { ic: '🔧', n: 'Engineer', d: 'Fixes things: one paid-help order on the trip is free.' },
  qm: { ic: '📦', n: 'Quartermaster', d: 'Packs smart: 5% more haul for everyone on the trip.' }
};
// a rare stop (about 1 in 20) is a golden card: a bold order that pays off adds 50% to the haul, any other order 15%
const EXRARE = [
  ['🏙', 'Through the haze the team sees towers: a lost city that is on no map at all.', 'Go in at once', 'Camp outside and study it', 'Streets of gold and a palace full of treasure. The find of a lifetime.', 'The city\'s gate collapsed behind them. They got out, barely, with nothing.', 'From the walls they mapped the city. The papers will pay a fortune for the drawings.'],
  ['👻', 'A ship with tattered sails drifts out of the fog with nobody aboard. Its hold is still full.', 'Board her', 'Tow her to safety', 'Chests of silver and a captain\'s log that tells of more.', 'The deck gave way. {c} fell into the hold and the ship began to sink.', 'They towed her home slowly. The salvage pays very well.'],
  ['🛸', 'A disc of silver metal lies half-buried, humming softly. The instruments go wild.', 'Open it up', 'Photograph and measure it', 'Inside: technology nobody on Earth can explain. Priceless.', 'A flash of light and every instrument fried. Whatever it was is gone.', 'Hundreds of photos and readings. Scientists will argue for decades.'],
  ['🐉', 'A skeleton the size of a ship lies in the rock, with wings.', 'Dig it all out', 'Take a few bones and the map', 'The whole skeleton. Every museum in the world wants it.', 'The rock face came down on the dig. A week of work lost.', 'A wing bone and a careful map. Enough to make the team famous.'],
  ['💎', 'A crack in the rock opens onto a cave lined with diamonds the size of eggs.', 'Fill the packs', 'Take a few and mark the spot', 'Packs full of diamonds. The crew is singing all the way home.', 'Greed. The crack closed on a packful and nearly on {c}.', 'A handful of perfect stones and a secret map.'],
  ['⏳', 'A sealed capsule with a date on it: opened in the year 3000. Someone buried it here on purpose.', 'Open it now', 'Bring it home sealed', 'Inside: plans for machines nobody has built yet.', 'It was booby-trapped. Smoke, a bang, and only ash inside.', 'Sealed and safe. Collectors are already bidding.'],
  ['🌈', 'A rainbow ends right at the team\'s feet, over a mound of old earth.', 'Dig right there', 'Laugh and walk on', 'A pot of gold. Really. Nobody believes it at home.', 'Just mud. And a very muddy crew.', 'They walked on smiling. Good luck follows the team.'],
  ['🗝', 'An old man offers the team a golden key and says it opens "the vault under the mountain".', 'Find the vault', 'Thank him and keep the key', 'The vault was real, and full.', 'The vault was a trap. Two days to dig out.', 'The key itself is solid gold and very old.']
];
const EXNIGHT = { from: 21, to: 6, m: 1.05, leg: 1.2 };
const EXLATE = .25; // joining a trip under way: 25% less cost and 25% less haul for every stop already passed
const WEXLIST = [
  { k: 'atlantis', ic: '🔱', n: 'Find Atlantis', d: 'Every nation\'s expeditions search the seas for the lost continent.' },
  { k: 'eldorado', ic: '🏆', n: 'The search for El Dorado', d: 'The whole world hunts the city of gold.' },
  { k: 'yeti', ic: '👣', n: 'Track the Yeti', d: 'Footprints in the snow. Every trip brings the world closer.' },
  { k: 'meteor', ic: '☄', n: 'The great meteor', d: 'A meteor shower has scattered star metal across the world. Bring it home.' },
  { k: 'ark', ic: '📜', n: 'The lost library', d: 'The pages of the world\'s oldest library are scattered across every continent.' },
  { k: 'kraken', ic: '🦑', n: 'Hunt the Kraken', d: 'Something huge is sinking ships. Every expedition helps find it.' }
];
const WEX = { days: 7, per: 250, min: 1500, pay: 8, xp: 100 };
// ----- Dec 7: the Explorers' Guild. Every trip, contract and joint expedition earns guild points; each rank adds 1% to every haul and opens new destinations -----
const EXGUILD = { ranks: [['Novice', 0], ['Pathfinder', 150], ['Trailblazer', 500], ['Master Explorer', 1200], ['Legend of the Guild', 2500]], haul: .01,
  ep: { careful: 10, standard: 15, daring: 25, leg: 40, joint: 10, back: 5 } };
// daily expedition contracts: three a day, each pays cash (scaled to the nation) and guild points
const EXCT = {
  go: { n: d => `Finish a ${d}`, g: 1, ep: 40 },
  bold: { n: () => 'Win 3 bold gambles on the trail', g: 3, ep: 40 },
  find: { n: () => 'Bring home 2 successful finds', g: 2, ep: 50 },
  joint: { n: () => 'Finish a joint expedition with another nation', g: 1, ep: 60 },
  daring: { n: () => 'Bring home a daring expedition', g: 1, ep: 50 },
  skill: { n: () => 'Score a perfect skill check', g: 1, ep: 30 },
  three: { n: () => 'Give orders at all three stops of one trip', g: 1, ep: 30 }
};
// joint expeditions: up to two partner nations (allies or the same alliance). Each pays its own cost; every partner adds 10% to everyone's haul,
// takes 2 points off the disaster chance and makes legendary finds 15% more likely. Partners can join until the first stop.
const EXJT = { max: 3, m: .1, d: .02, leg: .15, inviteMin: 30, voteMin: 3, agree: .03, emo: ['👍', '🎉', '😱', '🙏', '🔥', '💪', '🤞', '😂', '🧭', '🏆'], emoS: 4 };
// on a joint trip the party votes on bold or safe at each stop: the order goes when everyone has voted, or 3 minutes after the first vote
// (most votes wins; a tie goes the leader's way). When everyone agrees, the party gets a teamwork bonus: morale up and 3% more haul.
// bold orders pay off 65% of the time (+12% haul) and backfire 35% (+9% disaster chance); playing safe trims the danger a little;
// turning back ends the trip now with a sure, smaller haul that grows with the distance covered (always less than the trip cost on average)
// morale: every gamble that pays off (or paid help) lifts the crew a step, every one that backfires (or a stop left without orders)
// drops it a step, from -2 to +2; each step moves the odds of the next gamble by 5 points. Route: at the first two stops you pick
// where to head next. Rough ground pays more and is more dangerous, easy ground is a little safer; you must choose early in the leg.
const TREK = { stops: 3, mo: { p: .05, max: 2 }, rt: { r: { m: 1.06, d: .03, n: 'Rough going', d2: 'richer ground, more danger' }, e: { m: 1, d: -.02, n: 'Easy going', d2: 'a little safer' }, n: { m: 1, d: 0, n: 'Steady going', d2: 'no surprises' } }, rtLate: .35, hist: 12, f: [.24, .5, .76], jit: .04, p: .65, good: 1.1, bad: .09, safeD: -.01, spend: { cost: .08, m: 1.04, d: -.03 }, back: { base: .35, per: .4, bad: .85 }, seen: 40 };
// value unit: an expedition costs about 0.2% of GDP per hour away, so it matters at every size of nation
const EXP = { unit: .002, min: 5e5, push: { m: 1.35, d: .1 }, evChance: .55, refund: .4, rich: .15, art: .06, leg: .02, legLvl: .004, legX: 6, lvlD: .08, lvlM: .05, artM: .01, maxLvl: 5 };
const ARTS = Object.entries(EXPEDS).flatMap(([k, E]) => E.arts.map((a, i) => ({ id: k + i, k, n: a })));

const MISSIONS = {
  tax: { n: 'Collect taxes 8 times', goal: 8 }, prod: { n: 'Boost production 5 times', goal: 5 }, ops: { n: 'Run 15 operations', goal: 15 },
  research: { n: 'Fund research once', goal: 1 }, expand: { n: 'Expand your borders once', goal: 1 }, decide: { n: 'Make 2 decisions', goal: 2 },
  export: { n: 'Export 1,500 units on the market', goal: 1500 }, import: { n: 'Import 1,000 units on the market', goal: 1000 },
  win: { n: 'Win a battle', goal: 1, war: true }, approval: { n: 'Reach 70% approval', goal: 1, state: true }, stability: { n: 'Reach 65% stability', goal: 1, state: true },
  aid: { n: 'Send aid to another nation', goal: 1 }, recruit: { n: 'Recruit troops 3 times', goal: 3 }, infra: { n: 'Build infrastructure once', goal: 1 }, exped: { n: 'Send an expedition', goal: 1 }
};
const ACH = {
  firstWin: ['First Victory', 'Win your first battle'], conqueror: ['Conqueror', 'Capture an enemy capital'], prov10: ['Ten Provinces', 'Hold 10 provinces'], prov25: ['Empire', 'Hold 25 provinces'],
  tech10: ['Scholar', 'Reach tech level 10'], tech20: ['Visionary', 'Reach tech level 20'], gdp1b: ['Billion-Dollar Economy', 'GDP of $1 billion'], gdp10b: ['Economic Superpower', 'GDP of $10 billion'],
  rich: ['Fort Knox', '$100 million in the treasury'], streak7: ['Loyal Leader', 'A 7-day login streak'], diplomat: ['Diplomat', '3 allies at once'], trader: ['Merchant Prince', '50 market trades'],
  wonder: ['Wonder of the World', 'Complete a megaproject'], nuclear: ['Nuclear Power', 'Build a nuclear deterrent'], survivor: ['Survivor', 'Lead your nation for 30 days'],
  general: ['Legendary General', 'Have a 5-star general'], senator: ['Senator', 'Reach the rank of Senator'], president: ['President', 'Reach the rank of President'],
  explorer: ['Explorer', 'Complete 5 expeditions'], peacemaker: ['Peacemaker', 'Decommission your nuclear weapons'], hero: ['World Hero', 'Be a top-3 contributor when the world beats a crisis'], lawmaker: ['Lawmaker', 'Have 3 laws in force at once'], missions: ['Dedicated', 'Complete 30 daily missions'], dealmaker: ['Dealmaker', 'Complete 5 direct trades with other nations']
};
// achievement rewards: every achievement pays XP and cash (more for harder ones)
const ACH_TIER = { firstWin: 1, streak7: 1, trader: 1, lawmaker: 1, dealmaker: 1, prov10: 1, tech10: 1, diplomat: 2, rich: 2, gdp1b: 2, explorer: 2, missions: 2, nuclear: 2, senator: 2, peacemaker: 2, survivor: 2, conqueror: 3, prov25: 3, tech20: 3, gdp10b: 3, wonder: 3, general: 3, president: 3, hero: 3 };
const ACH_XP = [100, 250, 600], RANK_TAX = .03; // each rank also adds 3% to tax revenue
// a promotion pays out once: cash that grows with the rank (Mayor $6M ... World Power $150M), plus approval and stability
const promoCash = r => Math.round(1.5e6 * r * r);
const FLAG_LAYOUTS = ['solid', 'h2', 'h3', 'h3w', 'v2', 'v3', 'stripes', 'vstripes', 'cross', 'nordic', 'nordic1', 'saltire', 'union', 'diag', 'diag2', 'bend', 'tri', 'tri3', 'chevron', 'pall', 'hoistband', 'canton', 'starsstripes', 'border', 'frame', 'quad', 'quadcross', 'xquad', 'circle', 'lozenge', 'rays', 'checker', 'wavy', 'mountain', 'h4', 'v4', 'diag3', 'zigzag', 'gradient', 'chevup', 'sunrise', 'candy', 'rings', 'fimbri'];
const FLAG_EMBLEMS = ['none', 'star', 'star6', 'star8', 'stars', 'starring', 'sun', 'moon', 'moonstar', 'circle', 'ring', 'shield', 'cross', 'triangle', 'diamond', 'crown', 'laurel', 'anchor', 'gear', 'tree', 'peak', 'waves', 'bolt', 'leaf', 'tower', 'swords', 'eagle', 'atom', 'flame', 'heart', 'skull', 'snowflake', 'rocket', 'trident', 'globe', 'eye', 'key', 'paw', 'hexagon', 'hourglass', 'planet'];
const FLAG_COLORS = ['#c8102e', '#e8551e', '#f2c230', '#1e8f4e', '#0b6e4f', '#1f4fa8', '#0a2b6e', '#5fb6e8', '#6b2fa3', '#111111', '#ffffff', '#7a4a1f', '#d4a64a', '#e07a9c',
  '#8b0000', '#ff7f00', '#ffd700', '#7cc242', '#00a86b', '#00838f', '#1565c0', '#3949ab', '#002147', '#4a148c', '#9c27b0', '#c2185b', '#f48fb1', '#795548', '#9e9e9e', '#37474f', '#f5f0e1', '#b8860b'];
const FLAG_HEX = /^#[0-9a-fA-F]{6}$/;
const ANIMALS = { eagle: ['🦅', 'Eagle'], lion: ['🦁', 'Lion'], bear: ['🐻', 'Bear'], wolf: ['🐺', 'Wolf'], dragon: ['🐉', 'Dragon'], tiger: ['🐯', 'Tiger'], fox: ['🦊', 'Fox'], elephant: ['🐘', 'Elephant'], shark: ['🦈', 'Shark'], serpent: ['🐍', 'Serpent'], owl: ['🦉', 'Owl'], horse: ['🐎', 'Horse'], bison: ['🦬', 'Bison'], croc: ['🐊', 'Crocodile'], stag: ['🦌', 'Stag'], penguin: ['🐧', 'Penguin'], unicorn: ['🦄', 'Unicorn'], panda: ['🐼', 'Panda'], gorilla: ['🦍', 'Gorilla'], dolphin: ['🐬', 'Dolphin'], camel: ['🐫', 'Camel'], peacock: ['🦚', 'Peacock'], rooster: ['🐓', 'Rooster'], kangaroo: ['🦘', 'Kangaroo'], octopus: ['🐙', 'Octopus'], phoenix: ['🔥', 'Phoenix'], bee: ['🐝', 'Bee'], frog: ['🐸', 'Frog'] };
const FLAG_HOIST = ['tri', 'tri3', 'chevron', 'pall', 'hoistband'], FLAG_CANTON = ['canton', 'starsstripes'];
// a flag as an SVG string (used in the game, on public nation pages and on the server). Older flags ({ l, c: [3 colours], e }) draw exactly as before.
function flagSVG(f, w, h, ns) {
  w = w || 30; h = h || 20; f = f || {}; const c = (Array.isArray(f.c) ? f.c : []).slice(0, 4).map(x => FLAG_HEX.test(x) ? x : '#888'); while (c.length < 4) c.push(c.length === 3 ? c[0] : (c[c.length - 1] || '#888'));
  const [a, b, d, q] = c, R = (x, y, ww, hh, col) => `<rect x="${x}" y="${y}" width="${ww}" height="${hh}" fill="${col}"/>`, Pth = (p, col) => `<path d="${p}" fill="${col}"/>`;
  const sn = Math.max(3, Math.min(15, Math.round(f.sn || (f.l === 'starsstripes' ? 13 : 7)))); let g = '';
  switch (f.l) {
    case 'h2': g = R(0, 0, 30, 10, a) + R(0, 10, 30, 10, b); break;
    case 'h3': g = R(0, 0, 30, 7, a) + R(0, 6.67, 30, 6.67, b) + R(0, 13.33, 30, 6.67, d); break;
    case 'h3w': g = R(0, 0, 30, 20, a) + R(0, 5, 30, 10, b); break;
    case 'v2': g = R(0, 0, 15, 20, a) + R(15, 0, 15, 20, b); break;
    case 'v3': g = R(0, 0, 10, 20, a) + R(10, 0, 10, 20, b) + R(20, 0, 10, 20, d); break;
    case 'stripes': case 'starsstripes': { const sh = 20 / sn; for (let i = 0; i < sn; i++) g += R(0, +(i * sh).toFixed(3), 30, +(sh + .05).toFixed(3), i % 2 ? b : a); if (f.l === 'starsstripes') g += R(0, 0, 12.5, +(sh * Math.ceil(sn / 2)).toFixed(3), d); break; }
    case 'vstripes': { const n = Math.min(sn, 11), sw = 30 / n; for (let i = 0; i < n; i++) g += R(+(i * sw).toFixed(3), 0, +(sw + .05).toFixed(3), 20, i % 2 ? b : a); break; }
    case 'cross': g = R(0, 0, 30, 20, a) + R(12, 0, 6, 20, b) + R(0, 7, 30, 6, b); break;
    case 'nordic': g = R(0, 0, 30, 20, a) + R(8, 0, 6, 20, b) + R(0, 7, 30, 6, b) + R(9.5, 0, 3, 20, d) + R(0, 8.5, 30, 3, d); break;
    case 'nordic1': g = R(0, 0, 30, 20, a) + R(8.5, 0, 4, 20, b) + R(0, 8, 30, 4, b); break;
    case 'saltire': g = R(0, 0, 30, 20, a) + `<path d="M0 0 L30 20 M30 0 L0 20" stroke="${b}" stroke-width="3.4"/>`; break;
    case 'union': g = R(0, 0, 30, 20, a) + `<path d="M0 0 L30 20 M30 0 L0 20" stroke="${b}" stroke-width="3.6"/><path d="M0 0 L30 20 M30 0 L0 20" stroke="${d}" stroke-width="1.3"/>` + R(12, 0, 6, 20, b) + R(0, 7, 30, 6, b) + R(13, 0, 4, 20, d) + R(0, 8, 30, 4, d); break;
    case 'diag': g = R(0, 0, 30, 20, a) + Pth('M0 20 L30 0 L30 20 Z', b); break;
    case 'diag2': g = R(0, 0, 30, 20, a) + Pth('M0 0 L30 20 L0 20 Z', b); break;
    case 'bend': g = R(0, 0, 30, 20, a) + Pth('M0 20 L30 0 L30 20 Z', d) + `<path d="M0 20 L30 0" stroke="${q === a ? '#f2c230' : q}" stroke-width="5"/><path d="M0 20 L30 0" stroke="${b}" stroke-width="3"/>`; break;
    case 'tri': g = R(0, 0, 30, 10, b) + R(0, 10, 30, 10, d) + Pth('M0 0 L13 10 L0 20 Z', a); break;
    case 'tri3': g = R(0, 0, 30, 6.67, b) + R(0, 6.67, 30, 6.67, d) + R(0, 13.33, 30, 6.67, q) + Pth('M0 0 L12 10 L0 20 Z', a); break;
    case 'chevron': g = R(0, 0, 30, 10, b) + R(0, 10, 30, 10, d) + Pth('M0 0 L16 10 L0 20 Z', q) + Pth('M0 0 L12 10 L0 20 Z', a); break;
    case 'pall': g = R(0, 0, 30, 10, b) + R(0, 10, 30, 10, d) + `<path d="M0 0 L13 10 L30 10 M0 20 L13 10" stroke="${q}" stroke-width="5" fill="none"/><path d="M0 0 L13 10 L30 10 M0 20 L13 10" stroke="${a}" stroke-width="2.6" fill="none"/>` + Pth('M0 3 L9 10 L0 17 Z', a); break;
    case 'hoistband': g = R(0, 0, 30, 10, b) + R(0, 10, 30, 10, d) + R(0, 0, 10, 20, a); break;
    case 'canton': g = R(0, 0, 30, 20, a) + R(0, 0, 13, 10, b); break;
    case 'border': g = R(0, 0, 30, 20, b) + R(3, 3, 24, 14, a); break;
    case 'frame': g = R(0, 0, 30, 20, b) + R(1.6, 1.6, 26.8, 16.8, d) + R(3.2, 3.2, 23.6, 13.6, a); break;
    case 'quad': g = R(0, 0, 15, 10, a) + R(15, 0, 15, 10, b) + R(0, 10, 15, 10, b) + R(15, 10, 15, 10, a); break;
    case 'quadcross': g = R(0, 0, 15, 10, a) + R(15, 0, 15, 10, b) + R(0, 10, 15, 10, b) + R(15, 10, 15, 10, a) + R(13, 0, 4, 20, d) + R(0, 8, 30, 4, d); break;
    case 'xquad': g = Pth('M0 0 L30 0 L15 10 Z', a) + Pth('M30 0 L30 20 L15 10 Z', b) + Pth('M0 20 L30 20 L15 10 Z', a) + Pth('M0 0 L0 20 L15 10 Z', b) + `<path d="M0 0 L30 20 M30 0 L0 20" stroke="${d}" stroke-width="2.6"/>`; break;
    case 'circle': g = R(0, 0, 30, 20, a) + `<circle cx="15" cy="10" r="6" fill="${b}"/>`; break;
    case 'lozenge': g = R(0, 0, 30, 20, a) + Pth('M15 2 L28 10 L15 18 L2 10 Z', b) + `<circle cx="15" cy="10" r="4.6" fill="${d}"/>`; break;
    case 'rays': { g = R(0, 0, 30, 20, a); for (let i = 0; i < 16; i += 2) { const t1 = i / 16 * Math.PI * 2, t2 = (i + 1) / 16 * Math.PI * 2; g += Pth(`M15 10 L${(15 + 40 * Math.cos(t1)).toFixed(1)} ${(10 + 40 * Math.sin(t1)).toFixed(1)} L${(15 + 40 * Math.cos(t2)).toFixed(1)} ${(10 + 40 * Math.sin(t2)).toFixed(1)} Z`, b); } g = `<g>${g}</g>`; break; }
    case 'checker': { for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) g += R(x * 5, y * 5, 5, 5, (x + y) % 2 ? b : a); break; }
    case 'wavy': g = R(0, 0, 30, 20, a) + Pth('M0 7 Q7.5 4 15 7 T30 7 L30 13 Q22.5 16 15 13 T0 13 Z', b) + `<path d="M0 7 Q7.5 4 15 7 T30 7 M0 13 Q7.5 10 15 13 T30 13" stroke="${d}" stroke-width=".9" fill="none"/>`; break;
    case 'mountain': g = R(0, 0, 30, 20, a) + Pth('M0 20 L9 9 L14 14 L20 6 L30 17 L30 20 Z', b) + Pth('M18.2 8.3 L20 6 L21.9 8.4 L20.6 9 L20 8 L19.3 9 Z', d); break;
    case 'h4': g = R(0, 0, 30, 5.1, a) + R(0, 5, 30, 5.1, b) + R(0, 10, 30, 5.1, d) + R(0, 15, 30, 5, q); break;
    case 'v4': g = R(0, 0, 7.6, 20, a) + R(7.5, 0, 7.6, 20, b) + R(15, 0, 7.6, 20, d) + R(22.5, 0, 7.5, 20, q); break;
    case 'diag3': g = R(0, 0, 30, 20, a) + Pth('M0 14 L21 0 L30 0 L30 20 L0 20 Z', b) + Pth('M9 20 L30 6 L30 20 Z', d); break;
    case 'zigzag': { let p = 'M0 0 L8 0'; for (let i = 0; i < 8; i++) p += ` L11.5 ${(i * 2.5 + 1.25).toFixed(2)} L8 ${((i + 1) * 2.5).toFixed(2)}`; g = R(0, 0, 30, 20, b) + Pth(p + ' L0 20 Z', a); break; }
    case 'gradient': { const id = 'fg' + (a + b + d).replace(/#/g, ''); g = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${d}"/></linearGradient></defs><rect width="30" height="20" fill="url(#${id})"/>`; break; }
    case 'chevup': g = R(0, 0, 30, 20, a) + Pth('M0 20 L15 7 L30 20 L23.5 20 L15 12.6 L6.5 20 Z', b) + Pth('M6.5 20 L15 12.6 L23.5 20 Z', d); break;
    case 'sunrise': { g = R(0, 0, 30, 20, a); for (let i = 0; i < 12; i += 2) { const t1 = Math.PI + i / 12 * Math.PI, t2 = Math.PI + (i + 1) / 12 * Math.PI; g += Pth(`M15 20 L${(15 + 40 * Math.cos(t1)).toFixed(1)} ${(20 + 40 * Math.sin(t1)).toFixed(1)} L${(15 + 40 * Math.cos(t2)).toFixed(1)} ${(20 + 40 * Math.sin(t2)).toFixed(1)} Z`, b); } g += `<circle cx="15" cy="20" r="6.5" fill="${d}"/>`; break; }
    case 'candy': { g = R(0, 0, 30, 20, a); for (let x0 = -20; x0 <= 30; x0 += 5) g += `<path d="M${x0} 20 L${x0 + 20} 0" stroke="${b}" stroke-width="2.4"/>`; break; }
    case 'rings': g = R(0, 0, 30, 20, a) + `<circle cx="15" cy="10" r="8.5" fill="${b}"/><circle cx="15" cy="10" r="5.7" fill="${d}"/><circle cx="15" cy="10" r="2.9" fill="${q}"/>`; break;
    case 'fimbri': g = R(0, 0, 30, 20, a) + R(0, 6, 30, 8, b) + R(0, 7.3, 30, 5.4, d); break;
    default: g = R(0, 0, 30, 20, a);
  }
  // emblem: colour, position (centre, canton or hoist), size and count
  const ec = FLAG_HEX.test(f.ec) ? f.ec : f.l === 'starsstripes' ? b : d, ep = ['c', 'k', 'h'].includes(f.ep) ? f.ep : FLAG_CANTON.includes(f.l) ? 'k' : FLAG_HOIST.includes(f.l) ? 'h' : 'c';
  const sc = ({ 1: .72, 2: 1, 3: 1.3 })[f.es] || 1, en = f.en ? Math.max(1, Math.min(15, Math.round(f.en) || 1)) : 0;
  const [cx, cy, k0] = ep === 'k' ? [f.l === 'starsstripes' ? 6.25 : 6.5, f.l === 'starsstripes' ? 20 / sn * Math.ceil(sn / 2) / 2 : 5, .8] : ep === 'h' ? [f.l === 'hoistband' ? 5 : 5.2, 10, .78] : [15, 10, 1];
  const r = 5 * sc * k0, e = ec, fx = n => (+n).toFixed(2);
  const starP = (x, y, rr, pts, inner) => { let p = ''; for (let i = 0; i < pts * 2; i++) { const t = Math.PI / pts * i - Math.PI / 2, s = i % 2 ? rr * inner : rr; p += (i ? 'L' : 'M') + fx(x + s * Math.cos(t)) + ' ' + fx(y + s * Math.sin(t)); } return p + 'Z'; };
  const star = (x, y, rr, col) => Pth(starP(x, y, rr, 5, .45), col);
  const crescent = (x, y, rr) => Pth(`M${fx(x + rr * .3)} ${fx(y - rr * .95)} A${fx(rr)} ${fx(rr)} 0 1 0 ${fx(x + rr * .3)} ${fx(y + rr * .95)} A${fx(rr * .8)} ${fx(rr * .8)} 0 1 1 ${fx(x + rr * .3)} ${fx(y - rr * .95)} Z`, e);
  const S = (p, sw) => `<path d="${p}" stroke="${e}" stroke-width="${fx(sw)}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  const x = cx, y = cy;
  const em = {
    star: () => star(x, y, r * .95, e), star6: () => Pth(starP(x, y, r, 6, .55), e), star8: () => Pth(starP(x, y, r, 8, .4), e),
    stars: () => { const n = en || 3; if (n === 1) return star(x, y, r * .8, e); if (n > 5) { const cols = Math.ceil(Math.sqrt(n * 1.6)), rows = Math.ceil(n / cols), sx = r * 2 / cols, sy = r * 1.6 / rows, rr = Math.min(sx, sy) * .5; let s = ''; for (let i = 0; i < n; i++) { const rw = Math.floor(i / cols), inRow = Math.min(cols, n - rw * cols), cI = i - rw * cols; s += star(x - sx * (inRow - 1) / 2 + sx * cI, y - sy * (rows - 1) / 2 + sy * rw, rr, e); } return s; } const sp = Math.min(r * 2.4 / (n - 1), r * .95), rr = Math.min(r * .55, sp * .55); let s = ''; for (let i = 0; i < n; i++) s += star(x - sp * (n - 1) / 2 + sp * i, y, rr, e); return s; },
    starring: () => { const n = en || 12; let s = ''; for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2 - Math.PI / 2; s += star(x + r * .8 * Math.cos(t), y + r * .8 * Math.sin(t), r * .2, e); } return s; },
    sun: () => `<circle cx="${fx(x)}" cy="${fx(y)}" r="${fx(r * .64)}" fill="${e}"/>` + [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const t = i * Math.PI / 4; return `<line x1="${fx(x + r * .84 * Math.cos(t))}" y1="${fx(y + r * .84 * Math.sin(t))}" x2="${fx(x + r * 1.2 * Math.cos(t))}" y2="${fx(y + r * 1.2 * Math.sin(t))}" stroke="${e}" stroke-width="${fx(r * .22)}"/>`; }).join(''),
    moon: () => crescent(x, y, r * .9), moonstar: () => crescent(x - r * .2, y, r * .85) + star(x + r * .55, y, r * .35, e),
    circle: () => `<circle cx="${fx(x)}" cy="${fx(y)}" r="${fx(r * .8)}" fill="${e}"/>`, ring: () => `<circle cx="${fx(x)}" cy="${fx(y)}" r="${fx(r * .75)}" stroke="${e}" stroke-width="${fx(r * .25)}" fill="none"/>`,
    shield: () => Pth(`M${fx(x - r * .8)} ${fx(y - r)} H${fx(x + r * .8)} V${fx(y)} Q${fx(x + r * .8)} ${fx(y + r * .8)} ${fx(x)} ${fx(y + r * 1.1)} Q${fx(x - r * .8)} ${fx(y + r * .8)} ${fx(x - r * .8)} ${fx(y)} Z`, e),
    cross: () => R(fx(x - r * .24), fx(y - r), fx(r * .48), fx(r * 2), e) + R(fx(x - r), fx(y - r * .24), fx(r * 2), fx(r * .48), e),
    triangle: () => Pth(`M${fx(x)} ${fx(y - r)} L${fx(x + r)} ${fx(y + r * .8)} L${fx(x - r)} ${fx(y + r * .8)} Z`, e),
    diamond: () => Pth(`M${fx(x)} ${fx(y - r)} L${fx(x + r)} ${fx(y)} L${fx(x)} ${fx(y + r)} L${fx(x - r)} ${fx(y)} Z`, e),
    crown: () => Pth(`M${fx(x - r)} ${fx(y + r * .6)} L${fx(x - r)} ${fx(y - r * .35)} L${fx(x - r * .5)} ${fx(y + r * .1)} L${fx(x)} ${fx(y - r * .75)} L${fx(x + r * .5)} ${fx(y + r * .1)} L${fx(x + r)} ${fx(y - r * .35)} L${fx(x + r)} ${fx(y + r * .6)} Z`, e) + [-1, 0, 1].map(i => `<circle cx="${fx(x + i * r)}" cy="${fx(y - (i ? r * .35 : r * .75) - r * .16)}" r="${fx(r * .16)}" fill="${e}"/>`).join(''),
    laurel: () => { let s = ''; for (const side of [-1, 1]) for (let i = 0; i < 6; i++) { const t = (Math.PI * .15) + i / 5 * Math.PI * .7, lx = x + side * r * .85 * Math.sin(t), ly = y + r * .85 * Math.cos(t); s += `<ellipse cx="${fx(lx)}" cy="${fx(ly)}" rx="${fx(r * .17)}" ry="${fx(r * .36)}" transform="rotate(${fx(side * (90 - t * 180 / Math.PI) + (side > 0 ? 0 : 180))} ${fx(lx)} ${fx(ly)})" fill="${e}"/>`; } return s; },
    anchor: () => S(`M${fx(x)} ${fx(y - r * .6)} V${fx(y + r)} M${fx(x - r * .5)} ${fx(y - r * .25)} H${fx(x + r * .5)} M${fx(x - r * .85)} ${fx(y + r * .35)} Q${fx(x - r * .7)} ${fx(y + r * 1.05)} ${fx(x)} ${fx(y + r)} Q${fx(x + r * .7)} ${fx(y + r * 1.05)} ${fx(x + r * .85)} ${fx(y + r * .35)}`, r * .2) + `<circle cx="${fx(x)}" cy="${fx(y - r * .8)}" r="${fx(r * .22)}" stroke="${e}" stroke-width="${fx(r * .16)}" fill="none"/>`,
    gear: () => { let s = `<circle cx="${fx(x)}" cy="${fx(y)}" r="${fx(r * .55)}" stroke="${e}" stroke-width="${fx(r * .3)}" fill="none"/>`; for (let i = 0; i < 8; i++) s += `<rect x="${fx(x - r * .14)}" y="${fx(y - r)}" width="${fx(r * .28)}" height="${fx(r * .32)}" fill="${e}" transform="rotate(${i * 45} ${fx(x)} ${fx(y)})"/>`; return s; },
    tree: () => Pth(`M${fx(x)} ${fx(y - r)} L${fx(x + r * .55)} ${fx(y - r * .25)} L${fx(x + r * .3)} ${fx(y - r * .25)} L${fx(x + r * .75)} ${fx(y + r * .35)} L${fx(x + r * .45)} ${fx(y + r * .35)} L${fx(x + r * .9)} ${fx(y + r * .8)} L${fx(x - r * .9)} ${fx(y + r * .8)} L${fx(x - r * .45)} ${fx(y + r * .35)} L${fx(x - r * .75)} ${fx(y + r * .35)} L${fx(x - r * .3)} ${fx(y - r * .25)} L${fx(x - r * .55)} ${fx(y - r * .25)} Z`, e) + R(fx(x - r * .12), fx(y + r * .8), fx(r * .24), fx(r * .3), e),
    peak: () => Pth(`M${fx(x - r)} ${fx(y + r * .7)} L${fx(x - r * .3)} ${fx(y - r * .4)} L${fx(x)} ${fx(y)} L${fx(x + r * .35)} ${fx(y - r * .85)} L${fx(x + r)} ${fx(y + r * .7)} Z`, e),
    waves: () => S(`M${fx(x - r)} ${fx(y - r * .3)} q${fx(r * .25)} ${fx(-r * .3)} ${fx(r * .5)} 0 t${fx(r * .5)} 0 t${fx(r * .5)} 0 t${fx(r * .5)} 0 M${fx(x - r)} ${fx(y + r * .35)} q${fx(r * .25)} ${fx(-r * .3)} ${fx(r * .5)} 0 t${fx(r * .5)} 0 t${fx(r * .5)} 0 t${fx(r * .5)} 0`, r * .2),
    bolt: () => Pth(`M${fx(x + r * .25)} ${fx(y - r)} L${fx(x - r * .55)} ${fx(y + r * .15)} L${fx(x - r * .05)} ${fx(y + r * .15)} L${fx(x - r * .3)} ${fx(y + r)} L${fx(x + r * .55)} ${fx(y - r * .2)} L${fx(x + r * .05)} ${fx(y - r * .2)} Z`, e),
    leaf: () => Pth(`M${fx(x)} ${fx(y - r)} Q${fx(x + r * .9)} ${fx(y - r * .1)} ${fx(x)} ${fx(y + r * .75)} Q${fx(x - r * .9)} ${fx(y - r * .1)} ${fx(x)} ${fx(y - r)} Z`, e) + `<path d="M${fx(x)} ${fx(y - r * .6)} V${fx(y + r)}" stroke="${e}" stroke-width="${fx(r * .12)}"/>`,
    tower: () => Pth(`M${fx(x - r * .6)} ${fx(y + r)} V${fx(y - r * .5)} H${fx(x - r * .8)} V${fx(y - r)} H${fx(x - r * .45)} V${fx(y - r * .75)} H${fx(x - r * .15)} V${fx(y - r)} H${fx(x + r * .15)} V${fx(y - r * .75)} H${fx(x + r * .45)} V${fx(y - r)} H${fx(x + r * .8)} V${fx(y - r * .5)} H${fx(x + r * .6)} V${fx(y + r)} Z`, e),
    swords: () => S(`M${fx(x - r * .8)} ${fx(y - r * .8)} L${fx(x + r * .65)} ${fx(y + r * .65)} M${fx(x + r * .8)} ${fx(y - r * .8)} L${fx(x - r * .65)} ${fx(y + r * .65)}`, r * .18) + S(`M${fx(x + r * .35)} ${fx(y + r * .8)} L${fx(x + r * .8)} ${fx(y + r * .35)} M${fx(x - r * .35)} ${fx(y + r * .8)} L${fx(x - r * .8)} ${fx(y + r * .35)}`, r * .2),
    eagle: () => Pth(`M${fx(x - r)} ${fx(y - r * .45)} Q${fx(x - r * .55)} ${fx(y - r * .1)} ${fx(x - r * .2)} ${fx(y - r * .15)} L${fx(x)} ${fx(y - r * .55)} L${fx(x + r * .2)} ${fx(y - r * .15)} Q${fx(x + r * .55)} ${fx(y - r * .1)} ${fx(x + r)} ${fx(y - r * .45)} Q${fx(x + r * .75)} ${fx(y + r * .25)} ${fx(x + r * .25)} ${fx(y + r * .2)} L${fx(x + r * .3)} ${fx(y + r * .9)} L${fx(x)} ${fx(y + r * .6)} L${fx(x - r * .3)} ${fx(y + r * .9)} L${fx(x - r * .25)} ${fx(y + r * .2)} Q${fx(x - r * .75)} ${fx(y + r * .25)} ${fx(x - r)} ${fx(y - r * .45)} Z`, e) + `<circle cx="${fx(x)}" cy="${fx(y - r * .65)}" r="${fx(r * .2)}" fill="${e}"/>`,
    atom: () => [0, 60, 120].map(t => `<ellipse cx="${fx(x)}" cy="${fx(y)}" rx="${fx(r)}" ry="${fx(r * .36)}" stroke="${e}" stroke-width="${fx(r * .13)}" fill="none" transform="rotate(${t} ${fx(x)} ${fx(y)})"/>`).join('') + `<circle cx="${fx(x)}" cy="${fx(y)}" r="${fx(r * .2)}" fill="${e}"/>`,
    flame: () => Pth(`M${fx(x)} ${fx(y - r)} Q${fx(x + r * .2)} ${fx(y - r * .4)} ${fx(x + r * .55)} ${fx(y - r * .15)} Q${fx(x + r * .85)} ${fx(y + r * .3)} ${fx(x + r * .45)} ${fx(y + r * .75)} Q${fx(x)} ${fx(y + r * 1.05)} ${fx(x - r * .45)} ${fx(y + r * .75)} Q${fx(x - r * .85)} ${fx(y + r * .3)} ${fx(x - r * .4)} ${fx(y - r * .25)} Q${fx(x - r * .2)} ${fx(y)} ${fx(x - r * .1)} ${fx(y + r * .1)} Q${fx(x - r * .25)} ${fx(y - r * .6)} ${fx(x)} ${fx(y - r)} Z`, e),
    skull: () => `<path fill-rule="evenodd" fill="${e}" d="M${fx(x - r * .78)} ${fx(y - r * .1)} A${fx(r * .78)} ${fx(r * .78)} 0 1 1 ${fx(x + r * .78)} ${fx(y - r * .1)} Q${fx(x + r * .78)} ${fx(y + r * .4)} ${fx(x + r * .42)} ${fx(y + r * .5)} L${fx(x + r * .42)} ${fx(y + r * .95)} L${fx(x - r * .42)} ${fx(y + r * .95)} L${fx(x - r * .42)} ${fx(y + r * .5)} Q${fx(x - r * .78)} ${fx(y + r * .4)} ${fx(x - r * .78)} ${fx(y - r * .1)} Z M${fx(x - r * .5)} ${fx(y - r * .1)} a${fx(r * .2)} ${fx(r * .2)} 0 1 0 ${fx(r * .4)} 0 a${fx(r * .2)} ${fx(r * .2)} 0 1 0 ${fx(-r * .4)} 0 Z M${fx(x + r * .1)} ${fx(y - r * .1)} a${fx(r * .2)} ${fx(r * .2)} 0 1 0 ${fx(r * .4)} 0 a${fx(r * .2)} ${fx(r * .2)} 0 1 0 ${fx(-r * .4)} 0 Z"/>`,
    snowflake: () => { let p = ''; for (let i = 0; i < 6; i++) { const t = i * Math.PI / 3, ex = x + r * Math.cos(t), ey = y + r * Math.sin(t), mx = x + r * .55 * Math.cos(t), my = y + r * .55 * Math.sin(t); p += `M${fx(x)} ${fx(y)} L${fx(ex)} ${fx(ey)} M${fx(mx)} ${fx(my)} L${fx(mx + r * .3 * Math.cos(t + .8))} ${fx(my + r * .3 * Math.sin(t + .8))} M${fx(mx)} ${fx(my)} L${fx(mx + r * .3 * Math.cos(t - .8))} ${fx(my + r * .3 * Math.sin(t - .8))} `; } return S(p, r * .14); },
    rocket: () => Pth(`M${fx(x)} ${fx(y - r)} Q${fx(x + r * .45)} ${fx(y - r * .45)} ${fx(x + r * .32)} ${fx(y + r * .45)} L${fx(x + r * .7)} ${fx(y + r * .85)} L${fx(x + r * .25)} ${fx(y + r * .7)} L${fx(x - r * .25)} ${fx(y + r * .7)} L${fx(x - r * .7)} ${fx(y + r * .85)} L${fx(x - r * .32)} ${fx(y + r * .45)} Q${fx(x - r * .45)} ${fx(y - r * .45)} ${fx(x)} ${fx(y - r)} Z`, e),
    trident: () => S(`M${fx(x)} ${fx(y - r)} V${fx(y + r)} M${fx(x - r * .65)} ${fx(y - r * .75)} V${fx(y - r * .2)} Q${fx(x - r * .65)} ${fx(y + r * .15)} ${fx(x)} ${fx(y + r * .15)} Q${fx(x + r * .65)} ${fx(y + r * .15)} ${fx(x + r * .65)} ${fx(y - r * .2)} V${fx(y - r * .75)}`, r * .16),
    globe: () => `<circle cx="${fx(x)}" cy="${fx(y)}" r="${fx(r * .85)}" stroke="${e}" stroke-width="${fx(r * .13)}" fill="none"/><ellipse cx="${fx(x)}" cy="${fx(y)}" rx="${fx(r * .38)}" ry="${fx(r * .85)}" stroke="${e}" stroke-width="${fx(r * .11)}" fill="none"/>` + S(`M${fx(x - r * .85)} ${fx(y)} H${fx(x + r * .85)} M${fx(x - r * .7)} ${fx(y - r * .45)} H${fx(x + r * .7)} M${fx(x - r * .7)} ${fx(y + r * .45)} H${fx(x + r * .7)}`, r * .1),
    eye: () => S(`M${fx(x - r)} ${fx(y)} Q${fx(x)} ${fx(y - r * .8)} ${fx(x + r)} ${fx(y)} Q${fx(x)} ${fx(y + r * .8)} ${fx(x - r)} ${fx(y)} Z`, r * .14) + `<circle cx="${fx(x)}" cy="${fx(y)}" r="${fx(r * .3)}" fill="${e}"/>`,
    key: () => `<circle cx="${fx(x - r * .45)}" cy="${fx(y)}" r="${fx(r * .38)}" stroke="${e}" stroke-width="${fx(r * .17)}" fill="none"/>` + S(`M${fx(x - r * .08)} ${fx(y)} H${fx(x + r)} M${fx(x + r * .55)} ${fx(y)} V${fx(y + r * .38)} M${fx(x + r * .85)} ${fx(y)} V${fx(y + r * .3)}`, r * .17),
    paw: () => `<ellipse cx="${fx(x)}" cy="${fx(y + r * .35)}" rx="${fx(r * .48)}" ry="${fx(r * .4)}" fill="${e}"/>` + [[-.62, -.15], [-.24, -.62], [.24, -.62], [.62, -.15]].map(([dx, dy]) => `<ellipse cx="${fx(x + r * dx)}" cy="${fx(y + r * dy)}" rx="${fx(r * .19)}" ry="${fx(r * .25)}" fill="${e}"/>`).join(''),
    hexagon: () => Pth([0, 1, 2, 3, 4, 5].map(i => { const t = i * Math.PI / 3 - Math.PI / 6; return (i ? 'L' : 'M') + fx(x + r * .95 * Math.cos(t)) + ' ' + fx(y + r * .95 * Math.sin(t)); }).join(' ') + ' Z', e),
    hourglass: () => Pth(`M${fx(x - r * .7)} ${fx(y - r)} H${fx(x + r * .7)} L${fx(x + r * .1)} ${fx(y)} L${fx(x + r * .7)} ${fx(y + r)} H${fx(x - r * .7)} L${fx(x - r * .1)} ${fx(y)} Z`, e),
    planet: () => `<circle cx="${fx(x)}" cy="${fx(y)}" r="${fx(r * .55)}" fill="${e}"/><ellipse cx="${fx(x)}" cy="${fx(y)}" rx="${fx(r)}" ry="${fx(r * .3)}" stroke="${e}" stroke-width="${fx(r * .12)}" fill="none" transform="rotate(-20 ${fx(x)} ${fx(y)})"/>`,
    heart: () => Pth(`M${fx(x)} ${fx(y + r * .85)} C${fx(x - r * 1.3)} ${fx(y)} ${fx(x - r * .7)} ${fx(y - r * 1.05)} ${fx(x)} ${fx(y - r * .35)} C${fx(x + r * .7)} ${fx(y - r * 1.05)} ${fx(x + r * 1.3)} ${fx(y)} ${fx(x)} ${fx(y + r * .85)} Z`, e)
  }[FLAG_EMBLEMS.includes(f.e) ? f.e : 'none'];
  return `<svg ${ns ? 'xmlns="http://www.w3.org/2000/svg" ' : ''}class="flag" width="${w}" height="${h}" viewBox="0 0 30 20" preserveAspectRatio="none" role="img" aria-label="flag"><g>${g}${em ? em() : ''}</g>${f.fr ? '<rect x=".9" y=".9" width="28.2" height="18.2" fill="none" stroke="#ffd25e" stroke-width="1.8"/><rect x=".2" y=".2" width="29.6" height="19.6" fill="none" stroke="#7a5612" stroke-width=".45"/><rect x="2" y="2" width="26" height="16" fill="none" stroke="rgba(255,240,190,.55)" stroke-width=".35"/>' : '<rect x=".25" y=".25" width="29.5" height="19.5" fill="none" stroke="rgba(0,0,0,.35)" stroke-width=".5"/>'}</svg>`;
}
// STEEL UPKEEP: warships, aircraft and tanks need spare parts. Per 10 minutes: 0.2 steel per warship, 0.1 per aircraft, 0.02 per tank. With no steel, 0.2% of each falls into disrepair every 10 minutes (about 1% an hour).
const STEELUP = { ship: .2, air: .1, tank: .02, decay: .002, warnH: 6 };
const AUTO_TAX = .6; // share of one tax collection that arrives automatically every 10 minutes
const NUKE = { tech: 350, rank: 6, cash: 5e9, cash0: 500e6, inc: 10, steel: 4000, oil: 4000, goods: 2500, upkeep: 3e5 };
// mandatory international inspections for every nuclear nation: charged automatically once a day
const INSPECT = { base: 10e6, pct: .01, cap: 80e6, warhead: 1.5, everyH: 24 };
// a dirty bomb: a conventional missile carrying radioactive material. Far cheaper than a nuclear program; leaves a radioactive cloud over one province for 24 hours
const DIRTY = { tech: 120, tier: 2, mun: 100, rank: 3, cash: 5e8, cash0: 15e6, inc: 4, steel: 500, oil: 500, goods: 300, cdH: 12, h: 24, aggr: 25, km: 380 };
// imperial overstretch: only the very biggest empires (28 provinces or more) pay upkeep for every province past 27 (rising steeply), lose stability and risk far-off provinces breaking away
// paying off the World Council to lift sanctions or rogue status at once: 25% of the treasury (at least $50M), double for a rogue state, and doubling again for every payoff in the last 7 days
const BRIBE = { pct: .25, min: 50e6, rogueX: 2, windowD: 7 };
// province limit: 8 + 3 per rank (Chieftain 8 ... Sovereign 29 ... World Power 38). Above it, every extra province costs heavy upkeep,
// and after a 24-hour warning the farthest extra provinces rebel and become free land, a few an hour. Far-flung land (over 3,000 km
// from the capital) also tends to break away. The Rising Power is exempt.
const OVER = { base: 8, per: 3, cost: .00015, graceH: 24, rebelP: .05, rebelPer: .02, st: .3, farKm: 3000, farP: .0015, farMin: 6 };
// ADMINISTRATION: every province costs administration points. Core land (held 7+ days) costs 1, a colony (newer) costs 2, and land more than
// 3,000 km from the capital costs 1 more; the capital is free. Capacity = 10 + 3 per rank + 4 per level of Administrative offices (AI nations +6).
// Over capacity: production and taxes fall 3% per point (up to −45%), stability drains and there is upkeep. Only when badly over (25%+) and
// after a 24-hour warning do the farthest colonies break away and become free land. The Rising Power is exempt.
const ADMIN = { base: 20, per: 5, ai: 6, coreD: 7, coreDsmall: 3, colony: 2, /* Dec 9: a nation under the land-limit base turns colonies into core land in coreDsmall days instead of coreD, so newer nations can grow faster */ far: 1, farKm: 3000,
  office: { max: 5, cap: 4, cash: 2e7, steel: 600, goods: 400, cdH: 6 },
  over: { prod: .03, prodMax: .45, st: .1, stMax: 1.5, cost: .00004, severe: 1.25, graceH: 24, p: .01, pMax: .08, stFloor: 30, costMax: .02 } };
// VASSALS: win a capital siege choosing "make vassal" and the nation survives as your vassal: it keeps its land, pays tribute every 10 minutes
// (half a tax collection and 10% of its production), and neither side can attack the other. After 48 hours it may declare independence (war).
const OUTPOST = { max: 4, rank: 2, stageKm: 2500, def: 1.1, cdH: 2, conv: { cash: 25e6, steel: 500, oil: 300 }, est: { cash: 60e6, steel: 1000, oil: 600 } };
// outpost levels: each level reaches further (for supply lines) and defends a little better. Upgrades cost more for bigger economies.
const OUTLV = { max: 3, km: [0, 0, 500, 1000], def: [1, 1.1, 1.15, 1.2], rank: [0, 2, 3, 4], cost: [null, null, { cash: 8e7, steel: 2000, oil: 1200, gdp: .003 }, { cash: 2e8, steel: 5000, oil: 3000, gdp: .006 }] };
// supply lines: provinces far from your capital and outposts are harder to defend. Full strength within 2,000 km, two-thirds out to 3,500 km, one-third beyond.
const SUPPLY = { full: 2000, mid: 3500, midF: 2 / 3, farF: 1 / 3 };
const VASSAL = { tax: .5, res: .1, loot: .1, freeH: 48 };
// a launchable warhead: only for nations that already hold a deterrent, and very expensive
// nuclear warheads are a last resort: very expensive, slow to build, two weeks between launches, only after 24 hours of war, and devastating
const WARHEAD = { tech: 400, rank: 7, cash: 25e9, cash0: 2e9, inc: 20, steel: 9000, oil: 9000, goods: 6000, buildH: 24, holdH: 24, cdD: 14, warH: 0, rogueH: 72, km: 2600, nukedH: 72, falloutH: 48, winterH: 36, angerD: 7, aiWar: .5 };
// a nuclear strike on the Rising Power: +25 aggression only, no fallout, no rogue status. The warhead comes back armed once that Rising Power is gone. Once every 7 days.
const BOSSNUKE = { aggr: 25, cdD: 7 };
// conventional and non-nuclear heavy weapons: real options short of a nuke
// every heavy weapon belongs to a tier: the higher tiers take far more research, so the big weapons stay special
const HV_TIER = { 1: 'Tactical', 2: 'Strategic', 3: 'Advanced', 4: 'Superweapon' };
const HEAVY = {
  ballistic: { n: 'Ballistic missile', ic: '🚀', tech: 150, tier: 3, mun: 120, rank: 3, cash: 3e7, steel: 900, oil: 700, goods: 200, cdH: 6, aggr: 14, domeX: .5, pop: .04, troops: .1, gdp: .05, infra: 1, st: 6 },
  bombard: { n: 'Naval bombardment', ic: '⚓', tech: 20, tier: 1, mun: 40, rank: 2, ships: 10, oilPer: 5, cdH: 3, aggr: 7 },
  cyber: { n: 'Cyber attack', ic: '💻', tech: 90, tier: 2, mun: 0, rank: 2, cash: 2e7, goods: 300, cdH: 8, aggr: 5, h: 12, tax: .75, research: 1.5, trace: .35 },
  emp: { n: 'EMP strike', ic: '⚡', tech: 280, tier: 4, mun: 500, rank: 7, cash: 1e9, steel: 5000, oil: 5000, goods: 4000, cdH: 72, aggr: 40, h: 12, air: .3, gdp: .08, tax: .6, domeP: [1, .9, .8, .7, .6], domeH: [12, 10, 8, 6, 4] }, // a dome's level decides how likely the pulse knocks it out and how soon it comes back
  drones: { n: 'Drone swarm', ic: '🛸', tech: 30, tier: 1, mun: 30, rank: 2, cash: 5e6, oil: 200, goods: 300, cdH: 2, aggr: 6, troops: .06, air: .04 },
  hypersonic: { n: 'Hypersonic missile', ic: '☄', tech: 250, tier: 4, mun: 200, rank: 5, cash: 2.5e8, steel: 1200, oil: 900, goods: 400, cdH: 12, aggr: 18, pop: .06, troops: .15, gdp: .07, infra: 2, st: 8 },
  blockade: { n: 'Naval blockade', ic: '⛴', tech: 40, tier: 1, mun: 40, rank: 2, ships: 20, oilPer: 3, cdH: 12, aggr: 8, h: 12, tax: .7, gdp: .95 },
  raid: { n: 'Special forces raid', ic: '🎯', tech: 100, tier: 2, mun: 25, rank: 3, cash: 1.5e7, cdH: 8, aggr: 10, steal: .04, stealMax: 1e8, res: .1 },
  artillery: { n: 'Artillery barrage', ic: '💥', tech: 10, tier: 1, mun: 20, rank: 1, cash: 3e6, steel: 150, oil: 60, cdH: 2, aggr: 5, troops: .035, fort: 1 },
  cruise: { n: 'Cruise missile', ic: '🔥', tech: 70, tier: 2, mun: 50, rank: 2, cash: 1.5e7, steel: 400, oil: 400, goods: 100, cdH: 4, aggr: 8, domeX: 0, ftr: .5, infra: 1, troops: .03 }, // Dec 6: flies too low for a Golden Dome, but fighter jets can shoot it down
  bunker: { n: 'Bunker buster', ic: '🕳', tech: 160, tier: 3, mun: 100, rank: 4, cash: 6e7, steel: 1500, oil: 500, goods: 200, cdH: 8, aggr: 12, ftr: .35, fort: 3, bat: 2, troops: .02 }, // Dec 6: cracks a capital's fortifications and bunkers
  carpet: { n: 'Carpet bombing', ic: '✈', tech: 80, tier: 2, mun: 60, rank: 3, air: 40, oilPer: 4, cdH: 6, aggr: 16, pop: .025, troops: .07, infra: 1, st: 5 },
  // strikes unlocked by owning a prestige unit (Prestige page): more units make the strike stronger
  subsalvo: { n: 'Submarine missile salvo', ic: '🌊', pu: 'sub', tech: 180, tier: 3, mun: 150, rank: 4, cash: 3e8, oil: 1000, cdH: 8, aggr: 12, troops: .05, pop: .01, infra: 1, gdp: .03, st: 4, domeX: .5 },
  stealth: { n: 'Stealth bomber run', ic: '🛩', pu: 'bomber', tech: 170, tier: 3, mun: 120, rank: 4, cash: 4e8, oil: 2000, cdH: 8, aggr: 15, pop: .02, troops: .06, infra: 1, st: 6 },
  carrier: { n: 'Carrier strike group', ic: '🚢', pu: 'carrier', tech: 200, tier: 3, mun: 150, rank: 4, cash: 5e8, oil: 3000, cdH: 10, aggr: 14, troops: .08, ships: .1, air: .05 },
  sub: { n: 'Submarine strike', ic: '🌊', tech: 110, tier: 2, mun: 60, rank: 3, ships: 5, cash: 1e7, steel: 300, oil: 300, cdH: 6, aggr: 9, sink: .2 },
  orbital: { n: 'Orbital strike', ic: '🛰', tech: 320, tier: 4, mun: 400, rank: 7, cash: 7.5e8, steel: 4000, oil: 2000, goods: 3000, cdH: 48, aggr: 30, pop: .1, troops: .25, gdp: .12, infra: 3, st: 15 },
};
const DEBT_PROPOSE_MAX = .15; // only nations with debt under this share of GDP may propose debt relief in the Council
const EFFKEYS = ['tr', 'ap', 'st', 'pop', 'troops', 'tech', 'food', 'oil', 'steel', 'goods', 'infra', 'fort', 'train', 'aggr', 'gdp', 'unemp', 'infl', 'health', 'edu', 'debt', 'ships', 'air', 'spies', 'morale'];
const DEFBUDGET = { spend: 15, mil: 30, health: 25, edu: 25, infra: 20 };
const COVERT = {
  steal: { n: 'Steal technology', spies: 3, cost: 150000, d: 'Copy research from a more advanced nation (+1 tech level).' },
  sabotage: { n: 'Sabotage industry', spies: 2, cost: 100000, d: 'Destroy part of their stockpiles and damage infrastructure.' },
  unrest: { n: 'Incite unrest', spies: 2, cost: 100000, d: 'Fund protests: their stability −10 and approval −5.' },
  rig: { n: 'Interfere in election', spies: 3, cost: 200000, d: 'Swing their next election against the government (democracies only). Target yourself to swing your own election in your favour.' },
  fakenews: { n: 'Plant fake news', spies: 2, cost: 150000, d: 'Flood their media with lies: approval −8, stability −4, and the world blames them (+8 aggression).' },
  siphon: { n: 'Siphon funds', spies: 3, cost: 250000, d: 'Quietly move 2% of their treasury (up to $50M) into your own.' },
  recon: { n: 'Satellite reconnaissance', spies: 1, cost: 50000, d: 'Photograph their whole war machine: a full intelligence report on their army, fleet, air force, agents, treasury, generals and weapons.' },
  blackout: { n: 'Sabotage the power grid', spies: 3, cost: 300000, d: 'Black out their cities: production −40% and GDP −3% for 8 hours.' },
  crash: { n: 'Crash their stock market', spies: 3, cost: 300000, d: 'Spread panic on their exchanges: GDP −4% at once and tax revenue −20% for 8 hours.' },
  // the three strongest operations are tiered like the heavy weapons: they need research and rank, and their price grows with your own income
  wiretap: { n: 'Wiretap their alliance', spies: 6, cost: 6e7, inc: 3, tier: 3, tech: 150, rank: 5, d: 'Bug their alliance chat for 1 hour. The line is poor: you catch about half of what they say, with words missing. Half the time they are warned that someone is listening.' },
  bankers: { n: 'Leak to their bankers', spies: 5, cost: 3e7, inc: 2, tier: 2, tech: 90, rank: 4, d: 'Leak damaging figures to their lenders: their credit rating drops one step for 24 hours, so borrowing costs them more.' },
  falseflag: { n: 'False flag', spies: 8, cost: 1e8, inc: 4, tier: 3, tech: 180, rank: 5, d: 'Frame this nation. If your next operation in the next 6 hours is caught, the evidence points to them instead of you. One time in three the frame-up is exposed: it is pinned on you and the whole world hears about it.' },
  heist: { n: 'Crack the vault', spies: 0, cost: 0, skill: 'safe', solo: 1, d: 'Turn the dial, listen for the clicks and lock in the combination before the alarm. The better score takes the prize.' },
  cipher: { n: 'Break the code', spies: 0, cost: 0, skill: 'cipher', solo: 1, d: 'Work out the cipher and decode the message against the clock. A faster, cleaner decode beats your rival.' },
  warplans: { n: 'War room memory', spies: 0, cost: 0, skill: 'memory', solo: 1, d: 'Memorize the cards, then match the pairs once they flip face down. Fewer mistakes and a faster time win.' },
  assassinate: { n: 'Sharpshooter range', spies: 0, cost: 0, skill: 'sniper', solo: 1, d: 'Three bullets on the range: steady the swaying scope, hold your breath and hit the moving target. Shots near the centre score best.' },
  missile: { n: 'Missile defense', spies: 0, cost: 0, skill: 'missile', solo: 1, d: 'Missiles streak across the radar towards your cities. Tap to fire interceptors and choose which threats to stop first. You score for every city saved and every interceptor you have left.' },
  capital: { n: 'Pin the capital', spies: 0, cost: 0, skill: 'capital', solo: 1, d: 'A capital city is named and you pin it on the world map. The closer your pin, the more you score. Tap once to zoom in, tap again to drop the pin.' },
  border: { n: 'Border checkpoint', spies: 0, cost: 0, skill: 'border', solo: 1, d: 'Travellers arrive with their papers. Check each one against today\'s rules, then approve or deny before the queue builds. Every right call scores and every wrong one costs you.' },
  market: { n: 'Market sprint', spies: 0, cost: 0, skill: 'market', solo: 1, d: 'A price ticks up and down against the clock. Buy low and sell high as many times as you can to finish with the most money. Both players get the same price path.' },
  atc: { n: 'Air traffic control', spies: 0, cost: 0, skill: 'atc', solo: 1, d: 'Aircraft pour into your airspace. Tap one, then tap its runway, and keep them apart on the way down. Every safe landing scores and every collision costs you.' },
  bomb: { n: 'Bomb disposal', spies: 0, cost: 0, skill: 'bomb', solo: 1, d: 'Read the manual, then cut the wires in exactly the right order before the clock runs out. Three wrong cuts and the bomb goes off.' },
  convoy: { n: 'Naval convoy', spies: 0, cost: 0, skill: 'convoy', solo: 1, d: 'Steer your supply ship up a mined channel. Dodge the drifting mines, scoop up the floating crates and bring the hull home in one piece.' },
  signal: { n: 'Signal intercept', spies: 0, cost: 0, skill: 'signal', solo: 1, d: 'Tune your receiver until your wave sits exactly on top of the enemy signal, then lock it. Closer matches and faster locks score more.' },
  supply: { n: 'Supply lines', spies: 0, cost: 0, skill: 'supply', solo: 1, d: 'Link every city to the capital with as little road as you can. The closer you get to the shortest possible network, the higher you score.' },
  spy: { n: 'Spot the spy', spies: 0, cost: 0, skill: 'spy', solo: 1, d: 'One person in the crowd matches the description. Find them and tap them before they melt away. The crowd grows every round, and wrong arrests cost you.' },
  satellite: { n: 'Satellite photo', spies: 0, cost: 0, skill: 'satellite', solo: 1, d: 'Two satellite passes over the same base. Something moved, something vanished, something was repainted. Tap every change you can find.' },
  budget: { n: 'Budget balance', spies: 0, cost: 0, skill: 'budget', solo: 1, d: 'Share out the treasury so spending matches revenue to the dollar, inside every ministry\'s limits. Quick sums under pressure.' },
  rescue: { n: 'Rooftop rescue', spies: 0, cost: 0, skill: 'rescue', solo: 1, d: 'Fly a rescue helicopter over a city under fire. Hold to climb, let go to drop, skim the rooftops to pick people up and stay clear of the flak.' },
  tank: { n: 'Tank gunnery', spies: 0, cost: 0, skill: 'tank', solo: 1, d: 'Five targets across the hills, one shell each. Set the angle and the charge, allow for the wind and land it on the mark.' }
};
// World Council resolutions. kind: 'punish' and 'protect' name a target nation; 'global' applies to everyone. h = how long it lasts.
const RESOLUTIONS = {
  // measures against a nation
  sanction: { kind: 'punish', h: 24, n: 'Impose sanctions', d: 'Declares the target a rogue state for at least 12 hours: full trade embargo, trade agreements cancelled, allies walk away, and the world may attack it freely at +15% strength.' },
  embargo: { kind: 'punish', h: 24, n: 'Trade embargo', d: 'For 24 hours the target cannot use the world market and every trade agreement it has is suspended.' },
  armsEmb: { kind: 'punish', h: 36, n: 'Arms embargo', d: 'For 36 hours no nation may sell the target weapons: it cannot build warships or aircraft, and recruiting costs twice as much.' },
  freeze: { kind: 'punish', h: 24, n: 'Freeze foreign assets', d: 'A quarter of the target\'s treasury is frozen in foreign banks for 24 hours. The money comes back when the freeze ends or is lifted.' },
  condemn: { kind: 'punish', h: 24, n: 'Formal condemnation', d: 'A public rebuke: the target loses 10 approval and 8 stability, gains 20 aggression (a step closer to sanctions), and AI nations shun it for 24 hours.' },
  inspect: { kind: 'punish', h: 72, n: 'Nuclear inspections', d: 'Inspectors dismantle any warhead the target is still assembling (an armed one stays and can still be launched), and it cannot begin another for 72 hours. The target keeps its nuclear program, which only defends its capital. Only for nations with a nuclear program.' },
  // support for a nation
  ceasefire: { kind: 'protect', h: 12, n: 'Ceasefire order', d: 'For 12 hours no battles, missile or air strikes, or nuclear launches may happen between the target and anyone it is at war with. The wars stay declared, so use the time to negotiate.' },
  guarantee: { kind: 'protect', h: 48, n: 'Security guarantee', d: 'For 48 hours the target\'s provinces defend 20% better, and anyone who attacks it gains twice the usual aggression, which brings sanctions much sooner.' },
  aid: { kind: 'protect', h: 0, n: 'Humanitarian aid', d: 'Every nation that votes yes sends 1% of its treasury (up to $2M) and 5% of its food (up to 300). The target also gains 10 health and 6 stability. Not for rogue states.' },
  lift: { kind: 'protect', h: 0, n: 'Lift sanctions', d: 'Ends any embargo, arms embargo, asset freeze (the money comes back), condemnation and rogue-state status on the target, and lowers its aggression to 30. Not within 72 hours of it launching a nuclear strike.' },
  // worldwide treaties
  climate: { kind: 'global', h: 24, n: 'Climate accord', d: 'For 24 hours oil output falls 15% worldwide, and every nation gains 3 approval.' },
  arms: { kind: 'global', h: 24, n: 'Arms reduction treaty', d: 'For 24 hours military upkeep is 20% cheaper, but invasions cost 50% more.' },
  freetrade: { kind: 'global', h: 24, n: 'Free trade pact', d: 'For 24 hours market spreads shrink: imports are cheaper and exports pay more for everyone.' },
  peacekeeping: { kind: 'global', h: 24, n: 'Peacekeeping mandate', d: 'For 24 hours armies need 30 minutes to mobilize after a declaration of war, and every invasion adds twice the usual aggression.' },
  npt: { kind: 'global', h: 48, n: 'Non-proliferation treaty', d: 'For 48 hours no nation may start a nuclear program or assemble a warhead. Weapons already armed are not affected. The Council votes on this at most once every 4 days.' },
  health: { kind: 'global', h: 24, n: 'Global health initiative', d: 'For 24 hours every nation\'s health drifts 12 higher (faster population growth) and pandemics kill half as many people. Every nation pays 0.5% of its treasury when it passes.' },
  science: { kind: 'global', h: 24, n: 'Science cooperation', d: 'For 24 hours research costs 25% less for every nation.' },
  food: { kind: 'global', h: 24, n: 'Food security program', d: 'For 24 hours farms everywhere produce 20% more food and the world food price is 15% lower.' },
  debt: { kind: 'global', h: 24, n: 'Debt relief', d: 'Every nation in debt has 20% of the debt it held when this was proposed forgiven the moment it passes. Debt taken on during or after the vote is not forgiven. Only nations with debt under 15% of GDP can propose it. Printing the money pushes inflation 1 point higher worldwide for 24 hours.' },
  nonukes: { kind: 'global', h: 24, n: 'Nuclear weapons ban', d: 'For 24 hours no nation may launch a nuclear missile, drop a dirty bomb or test a nuclear weapon. The Council votes on a ban at most once every 3 days.' },
  tariffs: { kind: 'global', h: 24, n: 'Tariff war', d: 'For 24 hours market fees double and trade routes pay half their usual bonus. Self-sufficient nations come out ahead.' },
  freemarket: { kind: 'global', h: 72, n: 'Free market week', d: 'For 72 hours market fees are slashed, every nation earns 3% more tax, and GDP is 2% higher everywhere.' },
  truce: { kind: 'global', h: 24, n: 'World truce', d: 'For 24 hours no nation may declare a new war. Wars already declared go on. The Council votes on a world truce at most once a week.' },
  // pacts and declarations
  pact: { kind: 'pact', h: 72, n: 'Collective defense pact', d: 'Every nation that votes yes becomes a member for 72 hours. If anyone attacks a member (a battle, a strike or a nuke), every other member automatically declares war on the attacker. Choose whether it covers attacks by AI nations only or by anyone.' },
  custom: { kind: 'custom', h: 48, n: 'Custom resolution', d: 'Write your own resolution (up to 500 characters). If it passes it is listed as in force with everyone who voted for it, for 24, 48 or 72 hours. It is a public commitment: the game cannot enforce typed text. AI nations do not vote on custom resolutions.' }
};
const EVENTS = {
  recession: { n: 'Global Recession', d: 'Financial markets have crashed worldwide. Economies everywhere are contracting.', h: 8, mod: { gdp: .9, tax: .85, unemp: 3 },
    card: { t: 'Respond to the global recession', d: 'Factories are closing and unemployment is rising across the world. How will your government respond?', o: [['Large stimulus package', { tr: -3, unemp: -3, debt: 3 }], ['Cut taxes temporarily', { tr: -1.5, ap: 4, unemp: -1 }], ['Austerity — balance the budget', { tr: 2, unemp: 2, ap: -5 }]] } },
  pandemic: { n: 'Global Pandemic', d: 'A new virus is spreading across every continent. Nations with strong health systems will fare best.', h: 8, mod: { pandemic: 1, gdp: .95 },
    card: { t: 'The pandemic reaches your borders', d: 'Cases are rising quickly. Hospitals are preparing for a surge.', o: [['Strict lockdown', { pop: -.5, gdp: -4, ap: -3, health: 5 }], ['Emergency health funding', { tr: -2.5, health: 12, ap: 3 }], ['Keep everything open', { pop: -3, ap: -6 }]] } },
  oil: { n: 'Oil Crisis', d: 'A supply shock has sent oil prices soaring. Oil producers profit; importers suffer.', h: 8, mod: { price: { oil: 2.2 }, infl: 3 },
    card: { t: 'Oil prices are soaring', d: 'Fuel is suddenly very expensive. Transport and industry are under pressure.', o: [['Release strategic reserves', { oil: -80, ap: 4 }], ['Subsidize fuel', { tr: -2, ap: 3, infl: 1 }], ['Ration fuel', { ap: -4, oil: 60 }]] } },
  boom: { n: 'Commodity Boom', d: 'Global demand for steel and manufactured goods is surging.', h: 8, mod: { price: { steel: 1.8, goods: 1.4 }, gdp: 1.05 },
    card: { t: 'A commodity boom', d: 'Prices for steel and goods are surging worldwide.', o: [['Expand mining and factories', { tr: -1.5, steel: 80, goods: 40 }], ['Tax windfall profits', { tr: 2.5 }], ['Let the market run', { gdp: 2 }]] } },
  tech: { n: 'Technology Revolution', d: 'A breakthrough in computing is transforming economies. Research is cheaper for everyone.', h: 8, mod: { research: .6, gdp: 1.03 },
    card: { t: 'The technology revolution', d: 'New technology could transform your economy — if you invest.', o: [['National digital program', { tr: -2.5, tech: 1, edu: 4 }], ['Retrain affected workers', { tr: -1.5, unemp: -2 }], ['Wait and see', {}]] } },
  harvest: { n: 'Global Crop Failure', d: 'Droughts and blight have hit harvests worldwide. Food prices have doubled.', h: 8, mod: { price: { food: 2 }, food: .7, infl: 2 },
    card: { t: 'Food shortages', d: 'Global harvests have failed and food prices have doubled.', o: [['Import food at any cost', { tr: -2, food: 120 }], ['Ration food', { ap: -5, food: 40 }], ['Price controls', { ap: 3, infl: -1, food: -40 }]] } },
  finance: { n: 'Financial Crisis', d: 'Banks are failing and borrowing costs have spiked worldwide.', h: 8, mod: { rate: 4, infl: 2, gdp: .95 },
    card: { t: 'Banks are failing', d: 'Credit has frozen. Your largest banks need help.', o: [['Bail out the banks', { tr: -2.5, debt: 2, st: 3 }], ['Nationalize failing banks', { tr: -1, st: -2, gdp: -1 }], ['Let them fail', { unemp: 3, ap: -4 }]] } },
  /* Dec 9: four more world events */
  solar: { n: 'Solar Storm', d: 'A storm on the sun has scrambled satellites and radio everywhere. No covert operations can be launched until it passes.', h: 24, mod: { nospy: 1, gdp: .98 },
    card: { t: 'The solar storm', d: 'Screens are dark, phones are dead and the northern lights can be seen from the equator.', o: [['Harden the power grid', { tr: -1.5, infra: 1 }], ['Declare a night-sky holiday', { ap: 5, gdp: -1 }], ['Carry on by candlelight', { st: 1 }]] } },
  comet: { n: 'Comet Festival', d: 'A great comet is visible in daylight. People everywhere are celebrating, travelling and spending.', h: 8, mod: { gdp: 1.04, tax: 1.05 },
    card: { t: 'The comet festival', d: 'The whole world is looking up. Your people want a party.', o: [['A week of public festivals', { tr: -1, ap: 6 }], ['Sell comet souvenirs to the world', { tr: 1.5, goods: -40 }], ['Fund a comet probe', { tr: -2, tech: 1, edu: 3 }]] } },
  shipping: { n: 'Shipping Lane Blocked', d: 'A giant container ship has run aground in the world’s busiest strait. Goods and oil are stuck at sea and prices are climbing.', h: 8, mod: { price: { goods: 1.6, oil: 1.4 }, gdp: .97, infl: 1 },
    card: { t: 'The blocked strait', d: 'Your importers are frantic and your exporters cannot deliver.', o: [['Send tugs and engineers to help', { tr: -1, aggr: -6, ap: 2 }], ['Route trade the long way round', { tr: -1.5, oil: -60, goods: 40 }], ['Sell from your stockpiles at the high prices', { tr: 2, goods: -80 }]] } },
  fair: { n: 'World Fair', d: 'The World Fair has opened. Inventions are on show from every nation, research is quicker and visitors are spending freely.', h: 8, mod: { research: .8, gdp: 1.03 },
    card: { t: 'Your pavilion at the World Fair', d: 'Every nation is showing off. What goes in your pavilion?', o: [['Your best technology', { tr: -1.5, tech: 1, ap: 2 }], ['Your food and music', { tr: -.6, ap: 5 }], ['A modest stand', { st: 1 }]] } },
  peace: { n: 'Era of Peace', d: 'A wave of diplomacy is sweeping the world. Aggression fades faster and trade flourishes.', h: 8, mod: { aggr: 3, gdp: 1.03 },
    card: { t: 'A peace movement sweeps the world', d: 'Citizens everywhere are demanding disarmament and cooperation.', o: [['Cut the military budget', { troops: -100, tr: 2, ap: 4 }], ['Host a peace conference', { tr: -1, aggr: -20, ap: 2 }], ['Stay prepared', { st: 2 }]] } }
};

function UserError(msg) { const e = new Error(msg); e.user = true; return e; }
const fail = msg => { throw UserError(msg); };
const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
const num = v => Math.round(v).toLocaleString('en-US');
const money = v => (v < 0 ? '−$' : '$') + Math.round(Math.abs(v)).toLocaleString('en-US');
const moneyS = v => { const a = Math.abs(v), s = v < 0 ? '−$' : '$'; return a >= 1e12 ? s + (a / 1e12).toFixed(2) + 'T' : a >= 1e9 ? s + (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? s + (a / 1e6).toFixed(2) + 'M' : a >= 1e4 ? s + (a / 1e3).toFixed(0) + 'K' : s + Math.round(a); };

// ---------- decisions with real stakes ----------
// timed boosts (fields read like laws and wonders): gdp, tax and research are multipliers; ap, st and health are added to where they settle
const BOOST_KEYS = ['gdp', 'tax', 'research', 'def', 'ap', 'st', 'health', 'prod'];
// timed bonuses add up, but their combined total per kind is capped: at most +25% GDP, tax, production or defence (−25% research cost), +15 approval, stability or health; penalties stop at −40% / −30 points
const BOOST_CAP = { mul: ['gdp', 'tax', 'prod', 'def'], lo: .6, hi: 1.25, rLo: .75, rHi: 1.4, add: ['ap', 'st', 'health'], aLo: -30, aHi: 15 };
// Dec 10: GDP bonuses that ran out are remembered for a day (n.bEnd), so the GDP panel can say why GDP fell after they were cleared away
const bEndKeep = (n, now) => { const gone = (n.boosts || []).filter(b => (b.gdp != null || b.tax != null) && !(b.until > now)); if (!gone.length && !n.bEnd) return; n.bEnd = [...(n.bEnd || []), ...gone.map(b => { const o = { src: b.src || '', until: b.until }; if (b.gdp != null) o.gdp = b.gdp; if (b.tax != null) o.tax = b.tax; return o; })].filter(b => b.until > now - 25 * 36e5).slice(-12); if (!n.bEnd.length) delete n.bEnd; };
const boostSum = bs => { const o = {}; for (const k of BOOST_KEYS) { const xs = bs.filter(b => b[k] != null).map(b => b[k]); if (!xs.length) continue;
  if (BOOST_CAP.add.includes(k)) o[k] = Math.max(BOOST_CAP.aLo, Math.min(BOOST_CAP.aHi, xs.reduce((a, b) => a + b, 0)));
  else { const m = xs.reduce((a, b) => a * b, 1); o[k] = k === 'research' ? Math.max(BOOST_CAP.rLo, Math.min(BOOST_CAP.rHi, m)) : Math.max(BOOST_CAP.lo, Math.min(BOOST_CAP.hi, m)); } } return o; };
const BOOST_TXT = { prod: v => `${v > 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}% production`, gdp: v => `${v > 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}% GDP`, tax: v => `${v > 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}% tax revenue`, research: v => `${v < 1 ? '−' : '+'}${Math.round(Math.abs(1 - v) * 100)}% research costs`, def: v => `${v > 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}% defense`, ap: v => `${v > 0 ? '+' : '−'}${Math.abs(v)} approval`, st: v => `${v > 0 ? '+' : '−'}${Math.abs(v)} stability`, health: v => `${v > 0 ? '+' : '−'}${Math.abs(v)} health` };
const boostTxt = b => BOOST_KEYS.filter(k => b[k] != null).map(k => BOOST_TXT[k](b[k])).join(', ') + (b.h ? ` for ${b.h}h` : '');
// what a costly investment pays off in, from what the option is about
function payoffFor(e) {
  if ((e.tech || 0) > 0 || (e.edu || 0) > 0) return { research: .9, h: 24 };
  if ((e.troops || 0) > 0 || (e.fort || 0) > 0 || (e.train || 0) > 0 || (e.ships || 0) > 0 || (e.air || 0) > 0) return { def: 1.1, h: 24 };
  if ((e.gdp || 0) > 0 || (e.unemp || 0) < 0 || (e.infra || 0) > 0 || (e.goods || 0) > 0 || (e.steel || 0) > 0 || (e.oil || 0) > 0) return { gdp: 1.05, h: 24 };
  if ((e.health || 0) > 0 || (e.pop || 0) > 0 || (e.food || 0) > 0) return { health: 8, h: 24 };
  if ((e.st || 0) > (e.ap || 0) && (e.st || 0) > 0) return { st: 4, h: 24 };
  if ((e.ap || 0) > 0) return { ap: 4, h: 24 };
  return { tax: 1.05, h: 24 };
}
const DOUBLE = ['tr', 'debt', 'ap', 'st', 'pop', 'gdp', 'troops', 'ships', 'air', 'spies', 'aggr', 'unemp', 'infl', 'health', 'edu', 'morale', 'food', 'oil', 'steel', 'goods'];
const scaleEff = (e, k) => { const o = {}; for (const [x, v] of Object.entries(e)) o[x] = DOUBLE.includes(x) && typeof v === 'number' ? Math.round(v * k * 10) / 10 : v; return o; };
function enhanceEff(e) {
  if (!e || typeof e !== 'object') return e;
  // gambles: everything at stake is doubled, and the outcome also shapes the next 12 to 24 hours
  if (e.risk != null) { const ok = scaleEff(e.ok || {}, 2), bad = scaleEff(e.bad || {}, 2); ok.boost = payoffFor(e.ok || {}); bad.boost = { gdp: .95, h: 12 }; return { risk: e.risk, ok, bad }; }
  // costly investments (at least 1.5 tax collections, or a loan): they cost twice as much, and pay off for a whole day
  if ((e.tr || 0) <= -1.5 || (e.debt || 0) > 0) { const o = { ...e }; if (o.tr) o.tr = Math.round(o.tr * 2 * 10) / 10; o.boost = payoffFor(e); return o; }
  return e;
}
function enhanceDecks(cards, chains) {
  const card = c => c && c.o ? { ...c, o: c.o.map(o => [o[0], enhanceEff(o[1]), ...o.slice(2)]) } : c;
  const ch = {}; for (const k of Object.keys(chains)) ch[k] = card(chains[k]);
  return { cards: (cards || []).map(card), chains: ch };
}
function Core(PD, CARDS) {
  const tq = (W, d) => d * ((W && W.cfg && W.cfg.tm > 0 && W.cfg.tm < 1) ? W.cfg.tm : 1); // Chaos world: every timer runs faster (tm 0.1 = 90% shorter); 1 in the real world
  const P = PD.p, CN = PD.countries;
  CARDS = CARDS || [];
  const land = h => (P[h] ? P[h].j : []);
  const sea = h => (P[h] && P[h].s) || [];
  const nbrs = h => land(h).concat(sea(h));
  const pname = h => { const p = P[h]; if (!p) return 'Unknown'; return p.n === CN[p.ci] ? p.n : `${p.n}, ${CN[p.ci]}`; };
  // decisions with real stakes: costly investments pay off for a day, and gambles win and lose big (built from the card files, which stay as they are)
  const DEC = enhanceDecks(CARDS, CHAINS);
  let BL = {}; // the alliances of the world being worked on (set by world())
  const getCard = i => (typeof i === 'string' && i.startsWith('lg:')) ? LEGENDS[i.slice(3)] : (typeof i === 'string' && i.startsWith('ev:')) ? (EVENTS[i.slice(3)] || {}).card : (typeof i === 'string' && i.startsWith('ch:')) ? DEC.chains[i.slice(3)] : DEC.cards[i];

  function computeOwn(A) {
    const best = {};
    for (const [u, n] of Object.entries(A)) for (const [h, ts] of Object.entries(n.hexes || {})) { if (!P[h]) continue; if (!best[h] || ts > best[h].ts) best[h] = { u, ts }; }
    const caps = Object.entries(A).sort((a, b) => a[1].created - b[1].created);
    for (const [u, n] of caps) if (P[n.cap] && !(best[n.cap] && best[n.cap].cap)) best[n.cap] = { u, ts: 0, cap: true };
    return best;
  }
  // in a Chaos world the real world's peace laws (world truce, nuclear ban, non-proliferation treaty) are set aside: they come back with the real world
  const chaosMods = (m, cfg) => { if (cfg && cfg.chaos) { m.truce = false; m.nonukes = false; m.npt = false; } return m; };
  // global modifiers from the active world event and passed council resolutions
  function mods(ev, council, now) {
    const m = { gdp: 1, tax: 1, unemp: 0, infl: 0, rate: 0, price: {}, food: 1, oil: 1, research: 1, upkeep: 1, atkCost: 1, aggrDecay: 1, mobilize: 10, aggrPerAttack: 15, spread: 0, pandemic: 0, apBonus: 0, health: 0, pandemicCut: 1, npt: false, tradeMul: 1, nonukes: false, truce: false, nospy: false };
    if (ev && ev.key && EVENTS[ev.key] && now < ev.end) { const e = EVENTS[ev.key].mod; for (const [k, v] of Object.entries(e)) { if (k === 'price') Object.assign(m.price, v); else if (k === 'aggr') m.aggrDecay = v; else if (k === 'nospy') m.nospy = true; else if (k === 'unemp' || k === 'infl' || k === 'rate' || k === 'pandemic') m[k] += v; else m[k] *= v; } }
    const act = (council && council.active) || {};
    const on = k => act[k] && act[k] > now;
    if (on('climate')) { m.oil *= .85; m.apBonus += 3; }
    if (on('arms')) { m.upkeep *= .8; m.atkCost *= 1.5; }
    if (on('freetrade')) m.spread = .05;
    if (on('peacekeeping')) { m.mobilize = 30; m.aggrPerAttack = 30; }
    if (on('npt')) m.npt = true;
    if (on('health')) { m.health += 12; m.pandemicCut = .5; }
    if (on('science')) m.research *= .75;
    if (on('food')) { m.food *= 1.2; m.price = { ...m.price, food: (m.price.food || 1) * .85 }; }
    if (on('debt')) m.infl += 1;
    if (on('nonukes')) m.nonukes = true;
    if (on('tariffs')) { m.spread -= .08; m.tradeMul = .5; }
    if (on('freemarket')) { m.spread = Math.max(m.spread, .06); m.tax *= 1.03; m.gdp *= 1.02; }
    if (on('truce')) m.truce = true;
    return m;
  }
  // fresh-start season worlds (cfg.noAdmin): nukes come earlier with shorter waits, and the Golden Dome earlier still, so a defence always exists before the first warhead
  // and every nuclear consequence is timed for a 7-day season: half as long (so a victim can still recover before the end), with costs scaled to season wealth
  const seasonNukes = on => { WARHEAD.holdH = on ? 6 : 24; WARHEAD.buildH = on ? 6 : 24; /* tech levels are the same in seasons: nukes and domes stay rare */
    WARHEAD.warH = 0; /* no waiting period: a nation at war that has built and armed a warhead may launch it */ WARHEAD.rogueH = on ? 24 : 72; ROGUE_MIN = (on ? 6 : 12) * HOUR; WARHEAD.nukedH = on ? 36 : 72; WARHEAD.falloutH = on ? 24 : 48; WARHEAD.winterH = on ? 18 : 36; WARHEAD.angerD = on ? 3 : 7; NUKE.upkeep = on ? 1.5e6 : 3e5; INSPECT.cap = on ? 3e8 : 80e6; /* Nov 30: the season limit was $1B */
    // every other multi-day timer, sized for a 7-day season
    DOME.buildH = on ? 12 : 48; DOME.lv.h = on ? [0, 3, 4, 5, 6] : [0, 6, 8, 10, 12]; HEAVY.emp.cdH = on ? 36 : 72; HEAVY.orbital.cdH = on ? 24 : 48;
    CAPMOVE.cdH = on ? 24 : 72; CAPMOVE.holdH = on ? 12 : 24; CAPMOVE.weakH = on ? 12 : 24; VASSAL.freeH = on ? 24 : 48; COMEBACK.gapH = on ? 24 : 72; COMEBACK.shieldH = on ? 12 : 24;
    NTEST.cdD = on ? 2 : 7; DISARM.banD = on ? 2 : 7; BRIBE.windowD = on ? 2 : 7; NUKEACC.gapD = on ? 2 : 7; BLOC.inviteH = on ? 24 : 72; BLOC.stageH = on ? 1 : 3; ROUTE_D = on ? 2 : 7; };
  // A 7-day season is too short for the real world's tech ladder and prices, so inside a season every tech requirement is scaled to 10%,
  // the top ranks needed come down a step, and the big-ticket items cost a fraction. The real world keeps its own numbers: the originals
  // are remembered the first time and put back whenever a real-world step runs.
  const SEAS = { tech: .1, on: null, orig: null };
  function seasonScale(on) { on = !!on; if (SEAS.on === on) return; const T = v => Math.max(1, Math.round(v * SEAS.tech));
    const L = []; const reg = (o, k) => { if (o && typeof o[k] === 'number') L.push([o, k, o[k]]); else if (o && Array.isArray(o[k])) L.push([o, k, o[k].slice()]); };
    if (!SEAS.orig) { for (const o of [NUKE, WARHEAD, DOME, DIRTY, MISSILE]) reg(o, 'tech'); reg(DOME.lv, 'tech'); for (const o of Object.values(HEAVY)) { reg(o, 'tech'); reg(o, 'cash'); } for (const o of Object.values(COVERT)) reg(o, 'tech'); for (const o of Object.values(PUNITS)) for (const k of ['tech', 'cost', 'up', 'steel', 'oil']) reg(o, k);
      for (const k of ['rank', 'cash', 'inc', 'steel', 'oil', 'goods']) { reg(NUKE, k); reg(WARHEAD, k); reg(DOME, k); } for (const k of ['cash', 'steel', 'goods', 'oil']) reg(DOME.lv, k); reg(DIRTY, 'cash'); reg(DIRTY, 'rank');
      for (const o of Object.values(GRAND)) reg(o, 'cost'); for (const o of Object.values(UWONDERS)) reg(o, 'cost'); for (const o of SPACE.stages) { reg(o, 'floor'); reg(o, 'h'); } reg(GRANDC, 'failCdH'); SEAS.orig = L; }
    for (const [o, k, v] of SEAS.orig) o[k] = Array.isArray(v) ? v.slice() : v; SEAS.on = on; if (!on) return;
    const mul = (o, k, f, min) => { if (typeof o[k] === 'number') o[k] = Math.max(min || 0, Math.round(o[k] * f)); else if (Array.isArray(o[k])) o[k] = o[k].map(v => Math.round(v * f)); };
    for (const [o, k] of SEAS.orig) if (k === 'tech') { if (Array.isArray(o[k])) o[k] = o[k].map(T); else o[k] = T(o[k]); }
    NUKE.rank = 5; WARHEAD.rank = 6; DOME.rank = 4; DIRTY.rank = 2;
    mul(NUKE, 'cash', .1); mul(NUKE, 'inc', .4); mul(WARHEAD, 'cash', .03); mul(WARHEAD, 'inc', .15); mul(DOME, 'cash', .2); mul(DOME.lv, 'cash', .2); mul(DIRTY, 'cash', .3);
    for (const o of [NUKE, WARHEAD, DOME]) for (const k of ['steel', 'oil', 'goods']) mul(o, k, .2); for (const k of ['steel', 'goods', 'oil']) mul(DOME.lv, k, .2);
    for (const o of Object.values(HEAVY)) mul(o, 'cash', .3); for (const o of Object.values(PUNITS)) { mul(o, 'cost', .05); mul(o, 'up', .05); mul(o, 'steel', .25); mul(o, 'oil', .25); }
    for (const o of Object.values(GRAND)) { mul(o, 'cost', .02); } for (const o of Object.values(UWONDERS)) mul(o, 'cost', .02); for (const o of SPACE.stages) { mul(o, 'floor', .03); mul(o, 'h', .5, 2); } GRANDC.failCdH = 6; }
  function world(A, cfg, now, ev, council, blocs, crisis, ext) { now = now || Date.now(); NOADM = !!(cfg && cfg.noAdmin); seasonNukes(NOADM); seasonScale(NOADM); const W = { A, cfg: { ...DEFCFG, ...(cfg || {}) }, now, ev: ev || null, council: council || null, B: blocs || {}, CR: crisis || null, G: (ext && ext.games) || null, DIS: (ext && ext.dis) || [], NCT: (ext && ext.nct) || null, RESV: (ext && ext.resv && ext.resv.m) || null, RESVT: (ext && ext.resv && ext.resv.t) || 0, CAMPS: (ext && ext.camps) || [], PIR: (ext && ext.pir) || [], WW: (ext && ext.ww) || null, WEX: (ext && ext.wex) || null, MK: (ext && ext.mkt) || null, REAL: (ext && ext.real) || null, WILD: (ext && ext.wild) || null, changed: new Set(), news: [], notes: [], fallen: [] }; BL = W.B; W.m = chaosMods(mods(ev, council, now), cfg); if (W.CR && W.CR.key && now < W.CR.end && CRISES[W.CR.key] && CRISES[W.CR.key].during) for (const [k, v] of Object.entries(CRISES[W.CR.key].during)) W.m[k] *= v; W.OWN = computeOwn(A); return W; }
  const owner = (W, h) => W.OWN[h] && W.OWN[h].u;
  // a read-only pass (drawing a page) can freeze the world so province lists are worked out once per nation instead of on every call
  let HXC = null; const freeze = W => { HXC = { W, m: new Map() }; }, thaw = () => { HXC = null; };
  const hexesOf = (W, u) => { if (HXC && HXC.W === W) { let r = HXC.m.get(u); if (!r) { if (!HXC.all) { HXC.all = new Map(); for (const h of Object.keys(W.OWN)) { const o = W.OWN[h].u; let L = HXC.all.get(o); if (!L) HXC.all.set(o, L = []); L.push(+h); } } r = HXC.all.get(u) || []; HXC.m.set(u, r); } return r.slice(); }
    return Object.keys(W.OWN).filter(h => W.OWN[h].u === u).map(Number); };
  const rankOf = xp => { let i = 0; for (let j = 0; j < RANKS.length; j++) if ((xp || 0) >= RANKS[j][0]) i = j; return i; };
  const rankName = n => { const r = RANKS[rankOf(n.xp)][1], L = legendLvl(n); return L > 0 ? `${r} ⭐${L}` : r; }; // past the top rank, the Legend level shows beside it
  const maxHex = n => !n ? 0 : (n.ai && n.ai.boss) ? Infinity : adminCap(n); // kept for older callers: now the administration capacity
  // fresh-start season worlds have no province limit (the server sets cfg.noAdmin while one runs); the real world always has one
  let NOADM = false;
  // THE BIGGER MAP (v2): big provinces were split in two or more. A nation keeps every piece of a province it held; the extra pieces it
  // received ("legacy pieces", n.split) cost no administration and add no score while it still holds them from that day, so nothing changed for it.
  const legacy = (n, h) => !!(n && n.split && n.split[h] != null && n.hexes && n.hexes[h] === n.split[h]);
  // THE REAL-BORDER MAP (Dec 5): the switch changed province counts while land stayed the same. Extra provinces a nation got are 'legacy pieces' (n.split: no
  // administration, no score), and n.sizeExtra keeps the pieces it already had before. Size upkeep and population room count real provinces, minus legacy pieces,
  // plus sizeExtra: on the day of the switch every nation counts exactly what it counted before, and each province gained or lost afterwards counts as one.
  const provCountN = (W, u) => { const n = W.A[u], raw = hexesOf(W, u).length; if (!(W.cfg && W.cfg.map3) || !n) return Math.max(1, raw); return Math.max(1, raw - legacyCount(W, u) + (n.sizeExtra || 0)); };
  const legacyCount = (W, u) => { const n = W.A[u]; if (!n || !n.split) return 0; let k = 0; for (const h in n.split) if (legacy(n, h) && W.OWN[h] && W.OWN[h].u === u) k++; return k; };
  const landCount = (W, u) => hexesOf(W, u).length - legacyCount(W, u);
  // BUILDING TALL: a nation whose provinces are well developed on average earns more from each of them, so a small, built-up nation can
  // rival a sprawling one. The average development level (0 to 4) gives up to +32% GDP, +24% production, and doubles the score for development.
  // It reaches full strength at 12 provinces, so a two-province nation cannot max it out.
  const TALL = { gdp: .08, prod: .06, score: .25, full: 12 };
  const tallLvl = (W, u) => { if (!(W.cfg && W.cfg.tall) && !NOADM) return 0; /* always on in a fresh-start season, where building up should pay as well as spreading out */ const c = landCount(W, u); if (c < 1) return 0; return Math.min(DEV.max, devTotal(W, u) / c) * Math.min(1, c / TALL.full); };
  const adminCap = n => !n ? 0 : (n.ai && n.ai.boss) || NOADM ? Infinity : ADMIN.base + ADMIN.per * rankOf(n.xp || 0) + (n.ai ? ADMIN.ai : 0) + ADMIN.office.cap * (n.office || 0);
  // what one province costs to administer
  const coreDays = (W, u) => { if (W._cdT !== W.now) { W._cdT = W.now; W._cdc = {}; } const c_ = W._cdc[u]; if (c_ != null) return c_; const n = W.A[u]; let d = ADMIN.coreD; try { if (n && !n.ai && hexesOf(W, u).length < landCapBase(W)) d = ADMIN.coreDsmall; } catch (e) {} return (W._cdc[u] = d); };
  function provAdmin(W, u, h) { { const n0 = W.A[u]; if (legacy(n0, h)) return 0; if (n0 && n0.outposts && n0.outposts[h] && h != n0.cap) return 1; } const n = W.A[u], o = W.OWN[h]; if (!n || !o || o.u !== u || o.cap || +h === +n.cap) return 0; const core = (W.now - o.ts) / 864e5 >= coreDays(W, u); return (core ? 1 : ADMIN.colony) + (P[n.cap] && govKm(W, u, h) > ADMIN.farKm ? ADMIN.far : 0); }
  function adminState(W, u) { const n = W.A[u]; if (!n) return { cap: 0, used: 0, over: 0, prodF: 1 }; const cap = adminCap(n);
    if (!isFinite(cap)) return { cap, used: 0, over: 0, prodF: 1, core: 0, colony: 0, far: 0, severe: false };
    let used = 0, core = 0, colony = 0, far = 0; for (const h of hexesOf(W, u)) { const c = provAdmin(W, u, h); if (!c) continue; used += c; const o = W.OWN[h]; if ((W.now - o.ts) / 864e5 >= coreDays(W, u)) core++; else colony++; if (P[n.cap] && govKm(W, u, h) > ADMIN.farKm) far++; }
    const over = Math.max(0, used - cap), O = ADMIN.over; return { cap, used, over, core, colony, far, prodF: 1 - Math.min(O.prodMax, over * O.prod), severe: used > cap * O.severe, cost: over ? Math.round(Math.min(Math.max(1e5, (n.gdp || 0) * O.cost) * over, Math.max(0, n.cash || 0) * O.costMax)) : 0, st: over ? Math.min(O.stMax, over * O.st) : 0, since: n.admSince || 0, rebelAt: n.admSince ? n.admSince + O.graceH * HOUR : 0 }; }
  const overPaused = W => W.now < ((W.cfg && W.cfg.overPause) || 0);
  const adminF = (W, u) => { const n = W.A[u]; return !n || overPaused(W) || (n.ai && n.ai.boss) ? 1 : adminState(W, u).prodF; };
  const officeCost = (n, W) => { const l = (n.office || 0) + 1, O = ADMIN.office; return { cash: gp(W, n, Math.round(O.cash * Math.pow(l, 1.5)), GDPPX.office), steel: O.steel * l, goods: O.goods * l }; };
  const R = (W, a, b) => (W.A[a] && W.A[a].rel && W.A[a].rel[b]) || {};
  // when the last war between two nations ended in peace (0 if they never made peace); a peace treaty holds for PEACE_H hours
  const PEACE_H = 24;
  const TREATY_BREAK = { h: 1, x: 3 }; // a player may break a fresh peace treaty, but that war costs 3× the usual upkeep for its first hour (AI nations still keep the full 24 hours)
  function peaceSince(W, a, b) { const x = R(W, a, b), y = R(W, b, a), w = Math.max(x.war || 0, y.war || 0); if (!w) return 0; const pa = x.peace || 0, pb = y.peace || 0; return pa > w && pb > w ? Math.max(pa, pb) : 0; }
  function atWar(W, a, b) { const x = R(W, a, b), y = R(W, b, a); const w = Math.max(x.war || 0, y.war || 0); if (!w) return false; return !((x.peace || 0) > w && (y.peace || 0) > w); }
  const warSince = (W, a, b) => Math.max(R(W, a, b).war || 0, R(W, b, a).war || 0);
  // a cancellation by either side ends the deal, and both sides must agree again afterwards
  function pact(W, a, b, k) { if (k === 'trade' && (rogue(W, W.A[a]) || rogue(W, W.A[b]))) return false; const x = R(W, a, b), y = R(W, b, a), un = Math.max(x['un' + k] || 0, y['un' + k] || 0); return (x[k] || 0) > un && (y[k] || 0) > un && !atWar(W, a, b); }
  function offered(W, a, b, k) { const x = R(W, a, b), y = R(W, b, a), un = Math.max(x['un' + k] || 0, y['un' + k] || 0); return (x[k] || 0) > un && !((y[k] || 0) > un); }
  const others = (W, u) => Object.keys(W.A).filter(v => v !== u);
  const wars = (W, u) => others(W, u).filter(v => atWar(W, u, v));
  const allies = (W, u) => others(W, u).filter(v => pact(W, u, v, 'ally'));
  const embargoed = (W, n) => (n.embargo || 0) > W.now;
  // World Council measures on one nation (each field holds the time it ends)
  const measure = (W, n, k) => !!n && (k === 'frozen' ? !!(n.frozen && n.frozen.until > W.now) : (n[k] || 0) > W.now);
  const ceasefireMsg = (W, a, b) => measure(W, a, 'ceasefire') || measure(W, b, 'ceasefire') ? `A World Council ceasefire is in force between ${a.name} and ${b.name} for another ${fmtT(Math.max(a.ceasefire || 0, b.ceasefire || 0) - W.now)}. No battles, strikes or launches until it ends.` : null;
  // trade partners: nations with a trade agreement, plus allies (allies trade automatically). Rogue states and embargoed nations trade with no one.
  const tradesWith = (W, u, v) => (pact(W, u, v, 'trade') || (sameBloc(W, u, v) && !rogue(W, W.A[u]) && !rogue(W, W.A[v])) || (pact(W, u, v, 'ally') && !rogue(W, W.A[u]) && !rogue(W, W.A[v]))) && !embargoed(W, W.A[v]);
  const traders = (W, u) => embargoed(W, W.A[u]) ? [] : others(W, u).filter(v => tradesWith(W, u, v));
  const blocOf = (W, u) => { const n = W.A[u], b = n && n.bloc && W.B[n.bloc]; return b && (b.members || []).includes(u) ? b : null; };
  const sameBloc = (W, u, v) => { const b = blocOf(W, u); return !!b && b.members.includes(v); };
  const tradeDeals = (W, u) => others(W, u).filter(v => pact(W, u, v, 'trade'));
  const sanctioned = n => (n.aggr || 0) >= 50;
  // rogue state ("the North Korea treatment"): 75+ aggression brings a full embargo and isolation for at least 24 hours
  const ROGUE_AT = 75; let ROGUE_MIN = 12 * HOUR; // 6 hours inside a season (set in seasonNukes)
  const rogue = (W, n) => !!n && (n.rogue || 0) > (W ? W.now : Date.now());
  const oilF = n => ((n.res && n.res.oil) || 0) > 0 ? 1 : .6;
  const cheap = n => GOV[n.gov].cheap || 1;
  const moraleF = n => .75 + (n.morale == null ? 70 : n.morale) / 400;
  // diminishing returns: the first levels count fully, later ones less and less (stops one nation running away with the world)
  const soft = (x, s) => s * Math.log(1 + Math.max(0, x || 0) / s);
  // TECH GAP: a much more advanced nation is far harder to hurt. Strike and special-attack damage scales with the square root of the
  // attacker's tech (+10) over the target's (+10): tech 30 against tech 220 does about 42%, and a far more advanced attacker does up to 1.5x.
  // Ground battles use the square root of that again (tech 30 against 220 fights at about 65%).
  const gapF = (a, d) => !a || !d ? 1 : clamp(Math.sqrt(((a.tech || 0) + 10) / ((d.tech || 0) + 10)), .25, 1.5);
  const techF = n => (1 + soft(n.tech, 10) * .05) * (1 + n.train * .02);
  const devLvl = (n, h) => (n && n.dev && n.dev[h]) || 0;
  // a province within LOYAL.outKm of one of your own outposts is governed from there: it is half as likely to break away (on top of what development gives)
  const nearOutpost = (n, h) => !!(n && n.outposts) && Object.keys(n.outposts).some(k => k != h && n.hexes && n.hexes[k] && kmBetween(+h, +k) <= LOYAL.outKm);
  const loyalF = (n, h) => (1 - Math.min(LOYAL.max, devLvl(n, h) * LOYAL.per)) * (1 - UPG.min.list.interior.f * minL(n, 'interior')) * (nearOutpost(n, h) ? LOYAL.outF : 1); // how much of the usual breakaway chance a province keeps
  const leastLoyal = (n, hs, W, u) => { const d = h => W && u ? govKm(W, u, h) : kmBetween(h, n.cap); return hs.slice().sort((a, b) => d(b) * loyalF(n, b) - d(a) * loyalF(n, a))[0]; }; // far and undeveloped goes first
  const devTotal = (W, u) => { const n = W.A[u]; if (!n || !n.dev) return 0; let t = 0; for (const h of Object.keys(n.dev)) if (W.OWN[h] && W.OWN[h].u === u) t += n.dev[h] || 0; return t; };
  /* STEADY PRICES (Nov 30): prices that grow with a nation's GDP or tax income use the figures from its last PRICE UPDATE (once a day, every 6 hours in a season,
     on a fixed clock), so a price does not run away while you save. A price can still fall if your nation shrinks. */
  const PXH = () => (NOADM ? 6 : 24) * HOUR, pxNext = t => (Math.floor(t / PXH()) + 1) * PXH();
  const pxGdp = n => n && n.px && n.px.gdp != null ? Math.min(n.px.gdp, n.gdp || 0) : (n && n.gdp) || 0;
  // ---------- PRICES THAT KEEP UP WITH THE ECONOMY (Dec 5): a few prices were fixed amounts that the biggest nations now earn in a second. With the switch on (cfg.gdpPrices), each of these costs
  // the listed price or a small share of the buyer's GDP, whichever is higher. Small nations pay what they always did; AI nations always pay the listed price. LISTED keeps the original amounts.
  const GDPPX = { drones: .001125, cyber: .003, bunker: .008, ballistic: .005625, hypersonic: .015, emp: .05625, dome: .20, domeLv: [0, .02, .04, .06, .09], nuke: .04, outEst: .004, outConv: .0015, office: .0075, covert: .0004, tank: .000004, missile: .00001125, attack: .003 }; // Dec 5: attack prices (drones, cyber, ballistic, hypersonic, EMP, missiles, ground assaults) cut another 25%
  const LISTED = {}; // filled in once, when the game core is ready (see just above its return), before any screen can change a displayed price
  const gdpPxOn = W => !!(W && W.cfg && W.cfg.gdpPrices === true && !W.cfg.chaos);
  const gp = (W, n, listed, pct) => { if (!gdpPxOn(W) || !n || n.ai || !(pct > 0)) return listed; const v = pxGdp(n) * pct, r = v >= 1e9 ? 1e8 : v >= 1e7 ? 1e6 : v >= 1e5 ? 1e4 : 1; return Math.max(listed, Math.round(v / r) * r); };
  // the buyer's own price list for everything on the table above (the game screens read prices from here)
  const pricesFor = (W, u) => { const n = W.A[u]; return { on: gdpPxOn(W) && !!n && !n.ai, heavy: Object.fromEntries(Object.entries(LISTED.heavy).map(([k, c]) => [k, c ? gp(W, n, c, GDPPX[k]) : 0])), missile: gp(W, n, LISTED.missile, GDPPX.missile), tank: gp(W, n, LISTED.tank, GDPPX.tank),
    domeLv: LISTED.domeLv.map((c, i) => c ? gp(W, n, c, GDPPX.domeLv[i]) : 0), outEst: gp(W, n, LISTED.outEst, GDPPX.outEst), outConv: gp(W, n, LISTED.outConv, GDPPX.outConv) }; };
  const pxInc = (W, u) => { const n = W.A[u], live = taxIncome(W, u); return n && n.px && n.px.inc != null ? Math.min(n.px.inc, live) : live; };
  function pxRefresh(W, u) { const n = W.A[u]; if (!n || n.ai) return false; if (n.px && n.px.next > W.now && n.px.next <= W.now + PXH()) return false; n.px = { gdp: n.gdp || 0, inc: Math.round(taxIncome(W, u)), t: W.now, next: pxNext(W.now) }; return true; }
  const SPEC_RES = .5;
  // ---------- Dec 10 (Booming Republic's idea): ZONING. Any province you own can be zoned. Industrial: more steel and goods there and room for a few more people.
  // Residential: room for many more people, but less output there. Farmland: more food. Rezoning costs money and goods, and a province can be rezoned once a day.
  // n.zone[h] = { k, t }. Only counts while you hold the province. Admin switch: config.zoning.
  const ZONE = { cdH: 24, costF: .5, goods: 40, kinds: { ind: { n: 'Industrial', ic: '🏭', out: { steel: 1.25, goods: 1.25 }, popF: .1, d: '+25% steel and goods here, and room for 10% more people' }, res: { n: 'Residential', ic: '🏘', all: .75, popF: .5, d: 'Room for 50% more people here, but 25% less output' }, farm: { n: 'Farmland', ic: '🌾', out: { food: 1.4 }, popF: 0, d: '+40% food here' } } };
  const zoneOn = W => !(W && W.cfg && W.cfg.zoning === false);
  const zoneOf = (n, h) => (n && n.zone && n.zone[h] && ZONE.kinds[n.zone[h].k] ? n.zone[h].k : null);
  const zonePop = (W, u) => { const n = W.A[u]; if (!n || !n.zone || !n.hexes || !zoneOn(W)) return 0; let t = 0; for (const h of Object.keys(n.zone)) if (n.hexes[h]) { const K = ZONE.kinds[n.zone[h].k]; if (K && K.popF) t += (150000 + devLvl(n, h) * DEV.pop) * K.popF; } return t; };
  const zoneCost = (W, u) => ({ cash: Math.round(devCost(W, u, 1).cash * ZONE.costF / 1e5) * 1e5, goods: ZONE.goods });
  function zoneSet(W, u, h, k) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!zoneOn(W)) fail('Zoning is switched off.'); h = Number(h); if (!Number.isInteger(h) || !P[h] || owner(W, h) !== u) fail('You can only zone your own provinces.');
    k = String(k || ''); const cur = n.zone && n.zone[h], K = ZONE.kinds[k]; if (k !== 'none' && !K) fail('Choose Industrial, Residential or Farmland.'); if ((cur ? cur.k : 'none') === k) fail(`${pname(h)} is already zoned that way.`);
    if (cur && cur.t + tq(W, ZONE.cdH * HOUR) > W.now) fail(`${pname(h)} was rezoned recently. It can change again in ${fmtT(cur.t + tq(W, ZONE.cdH * HOUR) - W.now)}.`);
    n.zone = n.zone || {}; if (k === 'none') { n.zone[h] = { k: 'none', t: W.now }; touch(W, u); return { msg: `${pname(h)} is no longer zoned.` }; }
    const c = zoneCost(W, u); if (n.cash < c.cash || (n.res.goods || 0) < c.goods) fail(`Zoning costs ${money(c.cash)} and ${num(c.goods)} goods.`);
    n.cash -= c.cash; n.res.goods -= c.goods; n.zone[h] = { k, t: W.now }; gainXP(W, u, 4); log(n, `${K.ic} ${pname(h)} zoned ${K.n.toLowerCase()} for ${money(c.cash)} and ${num(c.goods)} goods.`, W); touch(W, u); W.selHex = h; return { msg: `${K.ic} ${pname(h)} is now ${K.n.toLowerCase()}: ${K.d.charAt(0).toLowerCase() + K.d.slice(1)}.` }; }
  // ---------- Dec 10: more to do with GOODS. Well-stocked shops (a day of goods in stock) lift approval and growth; a National Festival spends goods for a burst of approval and stability;
  // a GOODS CONVOY ships goods to a trade partner every 10 minutes: you are paid well above the export-contract price, they receive half the goods, and pirates near either capital halve the pay.
  const SHOPS = { days: 1, ap: 3, grow: 1.15 };
  const shopsOn = n => { if (!n || n.ai) return false; const need = Math.round(n.pop / 1000 * .05) * 144 * SHOPS.days; return need > 0 && (n.res.goods || 0) >= need; };
  const FEST = { h: 12, cdD: 3, days: 2, minGoods: 500, ap: 8, st: 5, grow: 1.25 };
  const festOn = (W, n) => !!(n && n.fest && n.fest.until > W.now);
  const festCost = n => Math.max(FEST.minGoods, Math.round(n.pop / 1000 * .05) * 144 * FEST.days);
  function festival(W, u) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (festOn(W, n)) fail(`The festival is still on: ${fmtT(n.fest.until - W.now)} left.`); const cd = ((n.fest && n.fest.t) || 0) + tq(W, FEST.cdD * 864e5);
    if (cd > W.now) fail(`Your people are still recovering from the last festival. The next can start in ${fmtT(cd - W.now)}.`); const g = festCost(n); if ((n.res.goods || 0) < g) fail(`A National Festival needs ${num(g)} goods (two days of what your people use). You have ${num(Math.floor(n.res.goods || 0))}.`);
    if (wars(W, u).some(v => W.A[v] && !W.A[v].ai)) fail('Nobody is in the mood for a festival during a war.'); n.res.goods -= g; n.fest = { t: W.now, until: W.now + tq(W, FEST.h * HOUR), g }; n.approval = clamp(n.approval + 3, 0, 100); gainXP(W, u, 15);
    news(W, u, `🎉 ${n.name} is holding a National Festival: ${num(g)} goods handed out, fireworks over the capital.`); touch(W, u); return { msg: `🎉 The National Festival has begun! Approval and stability rise for ${FEST.h} hours.`, fest: 1 }; }
  const CONVOY = { px: .8, recvF: .5, capTick: .02, maxQ: 1e7, pirKm: 2500, pirF: .5 };
  function convoySet(W, u, c) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (c.off) { if (!n.convoy) fail('You have no goods convoy.'); const to = W.A[n.convoy.to]; delete n.convoy; touch(W, u); return { msg: `Goods convoy${to ? ' to ' + to.name : ''} stopped.` }; }
    const v = String(c.to || ''), m = W.A[v]; if (!m || v === u || m.ai) fail('Choose another player nation.'); if (!tradesWith(W, u, v)) fail(`You need a trade pact or an alliance with ${m.name} first.`);
    const q = Math.floor(Number(c.q)), keep = Math.max(0, Math.floor(Number(c.keep) || 0)); if (!(q > 0) || q > CONVOY.maxQ) fail(`Enter how many goods to ship each hour (1 to ${num(CONVOY.maxQ)}).`); if (keep > 1e10) fail('Enter a sensible reserve.');
    const old = n.convoy && n.convoy.to === v ? n.convoy : {}; n.convoy = { to: v, q, keep, t: W.now, sold: old.sold || 0, got: old.got || 0, sent: old.sent || 0 }; touch(W, u); note(W, v, 'economy', `🚢 ${n.name} started a goods convoy to you: up to ${num(Math.floor(q * CONVOY.recvF))} goods an hour will arrive at your ports, free.`);
    return { msg: `🚢 Goods convoy started to ${m.name}: up to ${num(q)} goods an hour at ${money(RES.goods.p * CONVOY.px)} each. They receive half the goods.` }; }
  function convoyTick(W, u) { const n = W.A[u]; if (!n || !n.convoy || n.ai) return false; const o = n.convoy, v = o.to, m = W.A[v]; if (n.rtT && W.now - n.rtT < TICK) return false; n.rtT = W.now;
    const why = !m ? 'the partner nation is gone' : !tradesWith(W, u, v) ? 'no trade pact or alliance with them any more' : embargoed(W, n) ? 'a World Council embargo' : (n.blockade || 0) > W.now ? 'a blockade of your ports' : rogue(W, n) ? 'rogue status' : null;
    if (why) { if (o.fail !== why) { o.fail = why; return true; } return false; } let ch = false; if (o.fail) { delete o.fail; ch = true; }
    const pir = (W.PIR || []).find(p => p.until > W.now && P[p.h] && ((P[n.cap] && kmBetween(p.h, n.cap) <= CONVOY.pirKm) || (P[m.cap] && kmBetween(p.h, m.cap) <= CONVOY.pirKm))); if (!!o.pir !== !!pir) { if (pir) o.pir = pname(pir.h); else delete o.pir; ch = true; }
    const px = RES.goods.p * CONVOY.px * (pir ? CONVOY.pirF : 1), pr = production(W, u), cap = Math.max(0, taxIncome(W, u) * CONVOY.capTick); const q = Math.min(Math.floor(o.q / 6), Math.floor((n.res.goods || 0) - o.keep), Math.max(0, Math.floor(pr.goods || 0)), Math.floor(cap / px)); if (!(q > 0)) return ch;
    const got = Math.round(q * px); let recv = Math.floor(q * CONVOY.recvF); try { if (storeOn(W) && STORE.res.includes('goods')) recv = Math.max(0, Math.min(recv, Math.floor(storeRoom(W, v, 'goods')))); } catch (e) {}
    n.res.goods -= q; n.cash += got; n.rev = (n.rev || 0) + got; n.exp = (n.exp || 0) + got; if (recv > 0) { m.res.goods = (m.res.goods || 0) + recv; m.rtIn = { t: W.now, from: u, q: recv, sum: ((m.rtIn && m.rtIn.from === u && m.rtIn.sum) || 0) + recv }; touch(W, v); }
    o.sold = (o.sold || 0) + q; o.got = (o.got || 0) + got; o.sent = (o.sent || 0) + recv; o.last = { t: W.now, q, got, recv }; return true; }
  // ---------- REGIONAL SPECIALTIES (Dec 3): every country in the world has one signature industry that only its provinces can build, in three levels. ----------
  // Whoever holds the province can build it; it is lost if the province changes hands. Most give more of a resource and a little GDP; resorts add approval, strongholds add defence.
  const SPEC = { max: 3, costX: 1, cdMin: 10, gdpCap: .08, apCap: 5, kinds: {
    oil: { n: 'Giant oil fields', ic: '🛢', res: 'oil', gdp: .0008 }, crop: { n: 'Cash-crop plantations', ic: '🌿', res: 'food', gdp: .0012 }, grain: { n: 'Breadbasket farms', ic: '🌾', res: 'food', gdp: .0006 },
    mine: { n: 'Deep mines', ic: '⛏', res: 'steel', gdp: .0008 }, tech: { n: 'Electronics plants', ic: '💻', res: 'goods', gdp: .0008 }, lux: { n: 'Luxury houses', ic: '🍷', res: 'goods', gdp: .0016 },
    tour: { n: 'Resorts', ic: '🏖', gdp: .0014, ap: .25 }, trade: { n: 'Trade hubs', ic: '⚓', gdp: .0025 }, fish: { n: 'Fishing fleets', ic: '🎣', res: 'food', gdp: .0006 },
    fort: { n: 'Mountain strongholds', ic: '🏔', def: .08, gdp: .0004 }, craft: { n: 'Local workshops', ic: '🧵', res: 'goods', gdp: .0006 } },
    by: { oil: 'Saudi Arabia,United Arab Emirates,Qatar,Kuwait,Iraq,Iran,Oman,Libya,Venezuela,Nigeria,Angola,Kazakhstan,Azerbaijan,Norway,Brunei,Algeria,Russia,Turkmenistan,Yemen,Trinidad and Tobago,Gabon,Equatorial Guinea,South Sudan,Congo,Chad',
      crop: "Cuba,Dominican Republic,Haiti,Jamaica,Brazil,Colombia,Ethiopia,Sri Lanka,India,Côte d'Ivoire,Ghana,Vietnam,Indonesia,Honduras,Guatemala,Costa Rica,Nicaragua,El Salvador,Uganda,Rwanda,Burundi,Madagascar,Cameroon,Malawi,Zimbabwe,Ecuador,Philippines",
      grain: 'Ukraine,Canada,Argentina,Poland,Romania,Hungary,Uruguay,Paraguay,Belarus,Moldova,Bulgaria,Serbia,Sudan,Uzbekistan',
      mine: 'South Africa,Chile,Peru,DR Congo,Zambia,Botswana,Namibia,Mongolia,Bolivia,Guinea,Sierra Leone,Liberia,Mauritania,Niger,Mali,Burkina Faso,Papua New Guinea,Sweden,Australia,Suriname,Guyana',
      tech: 'Antarctica,Japan,South Korea,Taiwan,China,Germany,Malaysia,Czechia,Slovakia,Finland,Israel,United States,Thailand,Mexico,Bangladesh,Pakistan,Turkey,Slovenia,Estonia',
      lux: 'France,Italy,Spain,Portugal,Switzerland,Belgium,Luxembourg,Austria,Georgia',
      tour: 'Greece,Bahamas,Bermuda,Fiji,Croatia,Cyprus,Northern Cyprus,Morocco,Tunisia,Nepal,Bhutan,Iceland,New Zealand,Vanuatu,New Caledonia,Solomon Islands,Puerto Rico,Belize,Cambodia,Jordan,Montenegro,Albania,Tanzania,Kenya,Lebanon,Palestine,East Timor',
      trade: 'Egypt,Panama,Netherlands,Denmark,United Kingdom,Ireland,Djibouti',
      fish: 'Greenland,Falkland Islands,French Southern Lands,Somalia,Somaliland,Western Sahara,Senegal,Mozambique,Guinea-Bissau,Gambia,Benin,Togo,Latvia,Lithuania,Eritrea',
      fort: 'Afghanistan,Tajikistan,Kyrgyzstan,Armenia,Bosnia and Herzegovina,North Macedonia,Kosovo,Lesotho,Eswatini,North Korea,Syria,Laos,Myanmar,Central African Republic' },
    // what it is called in a few famous places
    nm: { Cuba: 'Tobacco farms', Brazil: 'Coffee estates', Colombia: 'Coffee estates', Ethiopia: 'Coffee estates', 'Sri Lanka': 'Tea gardens', India: 'Tea and spice estates', "Côte d'Ivoire": 'Cocoa plantations', Ghana: 'Cocoa plantations', Madagascar: 'Vanilla plantations', Jamaica: 'Sugar and rum estates', 'Dominican Republic': 'Sugar and rum estates', Ecuador: 'Banana plantations', Zimbabwe: 'Tobacco farms',
      'South Africa': 'Diamond and gold mines', Botswana: 'Diamond mines', Chile: 'Copper mines', 'DR Congo': 'Cobalt mines', Niger: 'Uranium mines', Australia: 'Iron ore mines', Sweden: 'Iron ore mines',
      Japan: 'Electronics plants', 'South Korea': 'Chip foundries', Taiwan: 'Chip foundries', China: 'Mega-factories', Germany: 'Car plants', 'United States': 'Tech campuses', Israel: 'Tech campuses', Bangladesh: 'Textile mills', Pakistan: 'Textile mills', Turkey: 'Textile mills', Mexico: 'Assembly plants',
      France: 'Vineyards', Spain: 'Vineyards', Portugal: 'Vineyards', Georgia: 'Vineyards', Italy: 'Fashion houses', Switzerland: 'Watchmakers and banks', Belgium: 'Chocolatiers', Luxembourg: 'Private banks', Bermuda: 'Pink-sand resorts', Antarctica: 'Research stations',
      Egypt: 'Canal tolls', Panama: 'Canal tolls', Netherlands: 'Great ports', 'United Kingdom': 'Financial district', Kenya: 'Safari lodges', Tanzania: 'Safari lodges', Nepal: 'Trekking lodges', Cambodia: 'Temple tours', Jordan: 'Ancient-city tours', Russia: 'Oil and gas fields', Norway: 'Offshore oil rigs', 'North Korea': 'Bunker networks' } };
  // single provinces known for something else than their country's specialty (same kind and bonuses, only the name changes). Dec 6: asked for by a player
  SPEC.pn = { Alentejo: { n: 'Ibérico pork farms', ic: '🐖' } };
  const SPECK = (() => { const m = {}; for (const [k, list] of Object.entries(SPEC.by)) for (const c of list.split(',')) m[c] = k; return m; })();
  const specOf = h => { const p = P[h]; if (!p) return null; const cn = CN[p.ci], k = SPECK[cn] || 'craft', K = SPEC.kinds[k]; const o = SPEC.pn[p.n]; return { k, ...K, n: (o && o.n) || SPEC.nm[cn] || K.n, ...(o && o.ic ? { ic: o.ic } : {}), country: cn }; };
  const specLvl = (n, h) => (n && n.spec && n.spec[h]) || 0;
  const specOn = W => !(W.cfg && W.cfg.spec === false);
  // the nation-wide part: GDP and approval from every specialty it holds (capped), worked out once per world
  function specSum(W, u) { const c = W._ss || (W._ss = {}); if (c[u]) return c[u]; const n = W.A[u]; let gdp = 0, ap = 0, lv = 0; if (specOn(W) && n && n.spec) for (const h of Object.keys(n.spec)) { if (owner(W, +h) !== u) continue; const l = n.spec[h], K = specOf(+h); lv += l; gdp += (K.gdp || 0) * l; ap += (K.ap || 0) * l; } return c[u] = { gdp: Math.min(SPEC.gdpCap, gdp), ap: Math.min(SPEC.apCap, ap), lv }; }
  const specCost = (W, u, lvl) => { const c = devCost(W, u, lvl + 1); return { cash: Math.round(c.cash * SPEC.costX / 1e5) * 1e5, steel: c.steel, goods: c.goods }; };
  function specUp(W, u, h) { const n = W.A[u]; if (!n) fail('Found a nation first.'); h = Number(h); if (!Number.isInteger(h) || !P[h]) fail('Unknown province.'); if (!specOn(W)) fail('Regional specialties are switched off.');
    if (owner(W, h) !== u) fail('You can only build in your own provinces.'); const K = specOf(h), lvl = specLvl(n, h) + 1; if (lvl > SPEC.max) fail(`${pname(h)} already has the best ${K.n.toLowerCase()}.`);
    if (devLvl(n, h) < lvl) fail(`Level ${lvl} ${K.n.toLowerCase()} need ${pname(h)} developed to ${DEV.names[lvl]} first.`);
    if ((W.DIS || []).some(x => x.h == h && x.until > W.now)) fail(`${pname(h)} is a disaster zone. Build once it recovers.`);
    if (left(W, n, 'spec')) fail(`Your specialist builders are busy: ${fmtT(left(W, n, 'spec'))}.`);
    const c = specCost(W, u, lvl); if (n.cash < c.cash || (n.res.steel || 0) < c.steel || (n.res.goods || 0) < c.goods) fail(`Level ${lvl} ${K.n.toLowerCase()} cost ${money(c.cash)}${c.steel ? `, ${num(c.steel)} steel` : ''}${c.goods ? `, ${num(c.goods)} goods` : ''}.`);
    n.cash -= c.cash; n.res.steel -= c.steel; n.res.goods -= c.goods; n.spec = n.spec || {}; n.spec[h] = lvl; n.cd.spec = W.now + tq(W, SPEC.cdMin * MIN * W.cfg.cd); W._ss = null; gainXP(W, u, 6 * lvl);
    log(n, `${K.ic} ${K.n} (level ${lvl}) built in ${pname(h)} for ${money(c.cash)}.`, W); if (lvl === SPEC.max) news(W, u, `${K.ic} ${n.name} finished its ${K.n.toLowerCase()} in ${pname(h)}.`);
    touch(W, u); W.selHex = h; return { msg: `${K.ic} ${K.n} level ${lvl} in ${pname(h)}: ${specTxt(K, lvl)}.` }; }
  const specTxt = (K, l) => [K.res ? `+${Math.round(SPEC_RES * l * 100)}% ${K.res} from this province` : '', K.def ? `+${Math.round(K.def * l * 100)}% defence here` : '', K.gdp ? `+${(K.gdp * l * 100).toFixed(2)}% GDP` : '', K.ap ? `+${(K.ap * l).toFixed(2)} approval` : ''].filter(Boolean).join(', ');
  const devCost = (W, u, lvl) => { const n = W.A[u], i = lvl - 1; return { cash: Math.round(DEV.base * Math.sqrt(Math.max(1, pxGdp(n) * DEV.gdpPct / DEV.base)) * DEV.mult[i] * catchCut(W, u) / 1e5) * 1e5, /* rises with the square root of GDP: a nation 35x richer pays about 6x more, so growing actually makes development feel cheaper */ steel: DEV.steel[i], goods: DEV.goods[i] }; };
  // a province changes hands: the new owner gets its development, one level lower (war and upheaval damage it)
  // TERRITORY POPULATION (Dec 5, off until the owner switches it on): n.tp[h] = the people living in each territory. n.pop stays the nation's total and every other rule
  // (growth, the population cap, GDP) still reads it, so nobody grows bigger or richer because of this. The territories only decide WHERE the people are:
  // an attack kills people only in the territory it hits, and captured land takes its people with it. New land starts small and fills up over a day or two, faster when developed.
  const TPOP = { start: 2e4, wt: [1, 3, 8, 25, 80], capWt: 3, drift: .02, hitX: 5, hitMax: .5, nukeGz: .7, nukeNear: .25 };
  const tpOn = W => !!(W && W.cfg && W.cfg.popTerr === true);
  function tpSync(W, u, extra, drift) { const n = W.A[u]; if (!n || !tpOn(W)) return null; const hs = hexesOf(W, u).map(String); if (extra != null && !hs.includes(String(extra))) hs.push(String(extra));
    const total = Math.max(0, n.pop || 0); if (!hs.length) { n.tp = {}; return n.tp; }
    const wt = h => TPOP.wt[Math.min(4, devLvl(n, h))] * (+h === +n.cap ? TPOP.capWt : 1); let sw = 0; for (const h of hs) sw += wt(h);
    const old = n.tp && typeof n.tp === 'object' && Object.keys(n.tp).length ? n.tp : null, tp = {};
    for (const h of hs) { const o = old && old[h]; tp[h] = old ? (typeof o === 'number' && isFinite(o) && o >= 0 ? o : Math.min(TPOP.start, total / hs.length)) : total * wt(h) / sw; }
    if (drift) for (const h of hs) tp[h] += (total * wt(h) / sw - tp[h]) * TPOP.drift; // people slowly settle where the jobs and homes are
    let sum = 0; for (const h of hs) sum += tp[h]; const k = sum > 0 ? total / sum : 0; for (const h of hs) tp[h] = Math.round(tp[h] * k);
    n.tp = tp; return tp; }
  // an attack on territory h: with the switch off, exactly the old rule (a share of the whole nation); with it on, a bigger share of that territory only
  function popHit(W, v, h, frac) { const d = W.A[v]; if (!d) return 0; frac = Math.max(0, frac || 0);
    if (!tpOn(W) || h == null) { const l = Math.floor((d.pop || 0) * frac); d.pop -= l; return l; }
    const tp = tpSync(W, v); if (!tp || tp[h] == null) { const l = Math.floor((d.pop || 0) * frac); d.pop -= l; return l; }
    const l = Math.min(tp[h], Math.floor(tp[h] * Math.min(TPOP.hitMax, frac * TPOP.hitX))); tp[h] -= l; d.pop = Math.max(0, (d.pop || 0) - l); return l; }
  // land changing hands: its people go with it
  function tpMove(W, from, to, h) { if (!tpOn(W)) return; const a = W.A[from], b = W.A[to]; if (!a || !b || from === to) return;
    const ta = tpSync(W, from, h); const moved = ta && ta[h] != null ? Math.min(ta[h], Math.max(0, a.pop || 0)) : 0; if (ta) delete ta[h];
    if (!b.tp || !Object.keys(b.tp).length) tpSync(W, to);
    a.pop = Math.max(0, (a.pop || 0) - moved); b.pop = (b.pop || 0) + moved; b.tp = b.tp || {}; b.tp[h] = (b.tp[h] || 0) + moved; }
  function xferDev(W, from, to, h, drop) { try { tpMove(W, from, to, h); } catch (e) {} const a = W.A[from], b = W.A[to], l = devLvl(a, h); if (a && a.bat && a.bat[h]) { a.bat = { ...a.bat }; delete a.bat[h]; } if (a && a.dev) delete a.dev[h]; if (b && l - (drop || 0) > 0) { b.dev = b.dev || {}; b.dev[h] = l - (drop || 0); } }
  // trade routes grow with age: a route counts once when new and up to twice after 7 days
  const routeStart = (W, u, v) => { if (pact(W, u, v, 'trade')) return Math.max(R(W, u, v).trade || 0, R(W, v, u).trade || 0); if (pact(W, u, v, 'ally')) return Math.max(R(W, u, v).ally || 0, R(W, v, u).ally || 0); return W.now; };
  let ROUTE_D = 7; // days for a route to reach full strength (2 in a fresh-start season)
  const routeW = (W, u, v) => 1 + Math.min(1, Math.max(0, W.now - routeStart(W, u, v)) / (ROUTE_D * 864e5));
  const tradeVal = (W, u) => { const n = W.A[u]; return traders(W, u).map(v => routeW(W, u, v)).sort((a, b) => b - a).slice(0, tcap(n)).reduce((s, x) => s + x, 0) * W.m.tradeMul; };
  const power = (W, u) => { const n = W.A[u]; return ((n.troops || 0) + (n.ships || 0) * 25 + (n.air || 0) * 20) * techF(n) * oilF(n) * GOV[n.gov].mil * moraleF(n) * (1 + (puF(n, 'atk') - 1 + puF(n, 'def') - 1) / 2); };
  /* FAIR SCORING (from the end of Season 1): rankings use each nation's average score over the last 12 hours, so a penalty ending or one lucky hour
     can't jump anyone to the top; GDP, army and fleets count with diminishing returns (each extra billion or 100K troops still counts, a little less), and
     the things that take effort count more: land held and developed, wins against real players, aid and relief given, and alliances kept */
  const FAIR_FROM = Date.parse('2026-11-21T14:34:00Z'), FAIR = { prov: 500, dev: 300, gdpS: 150e3, armyS: 150e3, fleetS: 60e3, popS: 40e3, win: 1500, winS: 60e3, aidS: 40e3, ally: 4000, allyMax: 6, avgH: 12, seasLand: 20 };
  const fairOn = W => ((W && W.now) || Date.now()) >= (+(W && W.cfg && W.cfg.fairFrom) || FAIR_FROM);
  // CLEAR SIDES (Dec 5): your Alliance is your team. Outside it a nation may hold at most ALLYCAP.out one-to-one defense pacts. Pacts made before this rule stay until someone ends them,
  // but nobody at the limit can add another, and nobody can sign with a nation that is at war with one of their own friends (no backing both sides of a war).
  const ALLYCAP = { out: 2 };
  const allyCapOn = W => !(W.cfg && (W.cfg.allyCap === false || W.cfg.chaos));
  const outPacts = (W, u) => others(W, u).filter(v => W.A[v] && pact(W, u, v, 'ally') && !sameBloc(W, u, v));
  const sideOf = (W, u) => others(W, u).filter(v => W.A[v] && (pact(W, u, v, 'ally') || sameBloc(W, u, v)));
  const keptAllies = (W, u) => { const n = W.A[u]; if (!n) return 0; const now = W.now || Date.now(), set = new Set(others(W, u).filter(v => W.A[v] && !W.A[v].ai && pact(W, u, v, 'ally') && ((n.rel || {})[v] || {}).ally <= now - 24 * HOUR));
    /* bloc-mates count too, once this nation has been in its bloc for a day (n.blocT is noted by the server when it joins) */ const b = n.bloc && W.blocs && W.blocs[n.bloc]; if (b && n.blocT && now - n.blocT >= 24 * HOUR) for (const v of b.members || []) if (v !== u && W.A[v] && !W.A[v].ai) set.add(v);
    if (allyCapOn(W)) { let mates = 0, out = 0; for (const v of set) { if (sameBloc(W, u, v)) mates++; else out++; } return mates + Math.min(ALLYCAP.out, out); } /* only the team and the allowed outside pacts count */
    return set.size; };
  // in a fresh-start season, land past 20 provinces counts with diminishing returns, so developing what you hold scores as well as grabbing more
  const landPts = (W, u) => { const c = landCount(W, u); return NOADM && c > FAIR.seasLand ? FAIR.seasLand + soft(c - FAIR.seasLand, FAIR.seasLand) : c; };
  // how much the season rule (Nov 29) changes a nation's land + development points, compared with the rule before it (used once to update the 12-hour history)
  const seasRuleDelta = (W, u) => { const c = landCount(W, u), d = devTotal(W, u); return Math.round(landPts(W, u) * FAIR.prov + d * FAIR.dev * (1 + TALL.score * tallLvl(W, u)) - c * FAIR.prov - d * FAIR.dev * (1 + TALL.score * (W.cfg && W.cfg.tall ? tallLvl(W, u) : 0))); };
  const sdH = (n, k) => (n[k] || 0) + ((n.sd && n.sd[k]) || 0) * .5; // stood-down units count half toward the score
  const fairScore = (W, u) => { const n = W.A[u], t = n.tally || {}; return Math.round(landPts(W, u) * FAIR.prov + devTotal(W, u) * FAIR.dev * (1 + TALL.score * tallLvl(W, u)) + soft((n.gdp || 0) / 5e5, FAIR.gdpS) + soft(sdH(n, 'troops') * .4, FAIR.armyS)
    + soft(sdH(n, 'ships') * 8 + sdH(n, 'air') * 6, FAIR.fleetS) + soft(n.tech, 10) * 60 + (n.xp || 0) * .1 + soft((n.pop || 0) / 2000, FAIR.popS) + (n.prestige || 0) * 50 + Object.keys(n.uwon || {}).length * UW.score
    + soft((t.pwins || 0) * FAIR.win, FAIR.winS) + soft((t.aidV || 0) / 1e5, FAIR.aidS) + Math.min(FAIR.allyMax, keptAllies(W, u)) * FAIR.ally); };
  const liveScore = (W, u) => fairOn(W) ? fairScore(W, u) : oldScore(W, u);
  const score = (W, u) => { const n = W.A[u]; if (!n) return 0; return fairOn(W) && n.rs != null ? n.rs : liveScore(W, u); };
  const oldScore = (W, u) => { const n = W.A[u]; return Math.round(hexesOf(W, u).length * 100 + sdH(n, 'troops') * .4 + sdH(n, 'ships') * 8 + sdH(n, 'air') * 6 + soft(n.tech, 10) * 60 + (n.xp || 0) * .1 + n.pop / 2000 + (n.gdp || 0) / 5e5 + devTotal(W, u) * DEV.score + (n.prestige || 0) * 50 + Object.keys(n.uwon || {}).length * UW.score); };
  const isCoastal = h => !!(P[h] && P[h].co);
  const hasCoast = (W, u) => hexesOf(W, u).some(isCoastal);

  // ---------- economy ----------
  const budget = n => ({ ...DEFBUDGET, ...(n.budget || {}) });
  // ---- money ledger: where a nation's treasury came from and went, per day (UTC), kept for 8 days. Private to the owner.
  // Every change to the treasury is filed under a heading; whatever nobody filed is caught by finSync and filed under the heading it is given.
  const FIN = { days: 8,
    i: { tax: 'Taxes you collected', taxauto: 'Automatic tax income', prov: 'Outlying provinces', market: 'Market sales', ovf: 'Warehouse overflow sold', trade: 'Aid, deals and gifts received', loans: 'Bonds issued (borrowed)', casino: 'Casino winnings', stocks: 'Stock sales', bonds: 'Treasury bonds', attacks: 'War loot', covert: 'Spy operations', rewards: 'Rewards, missions and bonuses', develop: 'Trade routes', tribute: 'Tribute from vassals', exped: 'Expeditions', projects: 'Project refunds', merch: 'Official gear refunds', nuclear: 'Nuclear and Golden Dome', military: 'Selling military units', expand: 'Expansion', ops: 'Operations and decisions', council: 'World Council', auto: 'Events and other automatic income', other: 'Other income' },
    o: { merch: 'Official gear (mugs and T-shirts)', bud_mil: 'Budget: military', bud_health: 'Budget: health', bud_edu: 'Budget: education', bud_infra: 'Budget: infrastructure', bud_other: 'Budget: other', dome: 'Golden Dome upkeep', size: 'Size upkeep (provinces past 20)', units: 'Elite unit upkeep', warcost: 'Cost of being at war', interest: 'Interest on debt', nuclear: 'Nuclear program, inspections and Dome', military: 'Recruiting and building forces', attacks: 'Attacks and strikes', research: 'Research', develop: 'Development and upgrades', expand: 'Expansion and new provinces', market: 'Market purchases', trade: 'Aid, deals and donations sent', loans: 'Debt repaid', casino: 'Casino losses', stocks: 'Stock purchases and fees', bonds: 'Treasury bonds bought (fees and bribes included)', projects: 'Megaprojects', covert: 'Spy operations', ops: 'Operations, decisions and laws', council: 'World Council and fines', admin: 'Administration over capacity', tribute: 'Tribute to your overlord', exped: 'Expeditions', tax: 'Taxes', auto: 'Events and other automatic costs', other: 'Other spending' } };
  function finAdd(W, n, cat, amt) { // amt: + money in, - money out
    if (!n || n.ai || !amt || !isFinite(amt)) return; const f = n.fin || (n.fin = { d: {} }); f.d = f.d || {};
    const k = Math.floor(((W && W.now) || Date.now()) / 864e5), day = f.d[k] || (f.d[k] = { i: {}, o: {} }), side = amt > 0 ? day.i : day.o;
    side[cat] = (side[cat] || 0) + Math.abs(amt);
    const ks = Object.keys(f.d); if (ks.length > FIN.days) for (const x of ks.sort((a, b) => a - b).slice(0, ks.length - FIN.days)) delete f.d[x];
    if (f.c != null) f.c += amt;
  }
  function finSync(W, n, cat) { // file whatever moved the treasury since the last look
    if (!n || n.ai) return; const f = n.fin || (n.fin = { d: {} }), c = n.cash || 0;
    if (f.c != null && isFinite(f.c) && Math.abs(c - f.c) >= 1) finAdd(W, n, cat || 'other', c - f.c);
    f.c = c;
  }
  const FIN_ACT = { tax: 'tax', recruit: 'military', navy: 'military', air: 'military', tanks: 'military', train: 'military', fort: 'military', research: 'research', expand: 'expand', infra: 'develop' };
  const FIN_CMD = { decide: 'ops', camp: 'attacks', attack: 'attacks', strike: 'attacks', heavy: 'attacks', dirty: 'attacks', launch: 'attacks', nuke: 'nuclear', ntest: 'nuclear', warhead: 'nuclear', disarm: 'nuclear', dome: 'nuclear', domeup: 'nuclear', domefix: 'nuclear', mun: 'military', reserve: 'military', pu: 'military', law: 'ops', gov: 'ops', cosmetic: 'ops', flag: 'ops', color: 'ops', exped: 'exped', wonder: 'projects', uwonder: 'projects', grand: 'projects', mission: 'rewards',
    offer: 'trade', offerok: 'trade', offerno: 'trade', offercancel: 'trade', aid: 'trade', relief: 'trade', games: 'trade', crisis: 'trade', bloc: 'trade', dip: 'trade', market: 'market', autobuy: 'market', xcontract: 'market', bonds: 'loans', covert: 'covert', casino: 'casino', outpost: 'expand', outpostrm: 'expand', office: 'expand', release: 'expand', independence: 'expand', freevassal: 'expand', develop: 'develop', movecap: 'develop', upg: 'develop', program: 'develop', route: 'develop', refine: 'develop' };
  const finCat = c => (c && (c.c === 'act' ? FIN_ACT[String(c.k)] || 'ops' : FIN_CMD[c.c])) || 'other';
  const debtRatio = n => (n.debt || 0) / Math.max(1, n.gdp || 1);
  // the credit rating drives the cost of borrowing, how much lenders allow, and investor confidence (GDP), approval and stability
  const CREDIT = { defaultH: 72,
    prem: { AAA: 0, AA: 1, A: 2.5, BBB: 5, BB: 9, B: 14, CCC: 22, D: 30 },          // added to the 3% base interest rate (per game year = one real day)
    cap: { AAA: 1.2, AA: 1.1, A: 1, BBB: .9, BB: .8, B: .7, CCC: 0, D: 0 },          // lenders stop once total debt reaches this share of GDP
    gdp: { AAA: 1.02, AA: 1, A: 1, BBB: .98, BB: .95, B: .91, CCC: .86, D: .8 },     // investor confidence on GDP
    ap: { AAA: 0, AA: 0, A: 0, BBB: 0, BB: -2, B: -5, CCC: -9, D: -12 },              // approval target
    st: { AAA: 0, AA: 0, A: 0, BBB: 0, BB: -1, B: -3, CCC: -6, D: -10 } };            // stability target
  const defaultedRecently = (W, n) => (n.defaulted || 0) > W.now - CREDIT.defaultH * HOUR;
  function rating(W, n) { if (defaultedRecently(W, n)) return 'D'; const r = debtRatio(n), L = ['AAA', 'AA', 'A', 'BBB', 'BB', 'B', 'CCC'], i = r < .3 ? 0 : r < .6 ? 1 : r < .9 ? 2 : r < 1.2 ? 3 : r < 1.5 ? 4 : r < 2 ? 5 : 6; return L[Math.min(6, i + ((n.credHit || 0) > (W ? W.now : Date.now()) ? 1 : 0))]; } // a leak to their bankers knocks the rating down a step for a while
  function interestRate(W, n) { return 3 + CREDIT.prem[rating(W, n)] + W.m.rate; }
  // combined effect of a nation's laws and wonders: multipliers (gdp, tax, research, xp, def, spend, oil) and additions (ap, st, unemp, health, edu, spread, tcap)
  const fxOf = n => { const o = []; for (const l of n.laws || []) if (LAWS[l]) o.push(LAWS[l]); for (const k of Object.keys(n.wonders || {})) if (WONDERS[k]) o.push(WONDERS[k].fx); const now = Date.now(); { const bs = (n.boosts || []).filter(b => b.until > now); if (bs.length) o.push(boostSum(bs)); } const bl = n.bloc && BL[n.bloc]; if (bl) for (const k of Object.keys(bl.done || {})) if (BPROJ[k]) o.push(BPROJ[k].fx); for (const k of Object.keys(n.uwon || {})) if (UWONDERS[k]) o.push(UWONDERS[k].fx); for (const k of Object.keys(n.gpdone || {})) if (GRAND[k]) o.push(GRAND[k].fx); if (n.space > 0) o.push({ tax: 1 + SPACE.tax * Math.min(n.space, SPACE.stages.length) }); if (n.accord) o.push({ ap: 2 }); return o; };
  const fxMul = (n, k) => { let v = 1; for (const f of fxOf(n)) if (f[k] != null) v *= f[k]; return v; };
  const fxAdd = (n, k) => { let v = 0; for (const f of fxOf(n)) if (f[k] != null) v += f[k]; return v; };
  const tcap = n => 5 + fxAdd(n, 'tcap');
  // nuclear effects: ground zero (taxes stop), fallout zone, worldwide nuclear winter
  const nuked = (W, n) => !!(n && n.nuked && n.nuked.until > W.now);
  const nukeF = (W, n, zero, fall, winter) => nuked(W, n) ? zero : (n.fallout || 0) > W.now ? fall : (n.winter || 0) > W.now ? winter : 1;
  // heavy taxes choke the economy: every point above 25% cuts GDP 1.5% (50% tax = −37.5%), and above 25% an approval under 25 caps stability at 40 + 2× approval (fortifications can't hold down a furious people)
  const TAXDRAG = { from: 25, per: .015, apLow: 25, stBase: 40 }, taxDrag = n => 1 - Math.max(0, (n.tax || 20) - TAXDRAG.from) * TAXDRAG.per;
  function gdpTarget(W, u) {
    const n = W.A[u], b = budget(n);
    const pc = 187.5 * (1 + soft(n.tech, 10) * .04) * (1 + soft(n.infra, 10) * .05) * (.7 + (n.edu == null ? 50 : n.edu) / 100 * .6) * (.85 + (n.health == null ? 50 : n.health) / 100 * .3)
      * (1 + tradeVal(W, u) * .03) * (1 + soft(devTotal(W, u), 20) * DEV.gdp) * fxMul(n, 'gdp') * (1 - (n.unemp == null ? 6 : n.unemp) / 100) * (.8 + n.stability / 500) * (1 - Math.max(0, (n.infl || 0) - 5) / 100)
      * (sanctioned(n) ? .85 : 1) * (rogue(W, n) ? .85 : 1) * (radOn(W, n) ? .94 : 1) * nukeF(W, n, .6, .85, .95) * Math.pow(.96, wars(W, u).filter(v => !(W.A[v] && W.A[v].ai && W.A[v].ai.boss)).length) * CREDIT.gdp[rating(W, n)] * (.92 + (n.iq == null ? 50 : n.iq) / 100 * .16) * taxDrag(n) * (1 + TALL.gdp * tallLvl(W, u)) * (1 + specSum(W, u).gdp) * realGdpF(W, u) * W.m.gdp;
    return n.pop * pc;
  }
  // development aid: nations far behind the world leader earn up to +50% tax revenue, shrinking as they catch up
  const CATCH = { from: .6, full: .1, tax: 1, xp: 1, cd: .3, prod: .5, cheap: .3 };
  // Dec 6 (owner's decision): catch-up also gives up to +50% production and up to 30% off research, infrastructure, fortifications and province development.
  // Admin: config.catchX scales every catch-up effect (1 = normal, 0 = off, up to 2).
  const catchX = W => { const x = W && W.cfg && W.cfg.catchX; return x == null ? 1 : clamp(+x || 0, 0, 2); };
  const catchCut = (W, u) => (W && u && W.A && W.A[u]) ? 1 - CATCH.cheap * Math.min(1, catchF(W, u)) : 1;
  // the great-power upkeep and tax (below) are phased in over 48 hours from config.bigSince, so nobody feels a sudden hit
  const bigRamp = W => { const s = W && W.cfg && W.cfg.bigSince; return s ? clamp(((W.now || Date.now()) - s) / (48 * HOUR), 0, 1) : 1; };
  // FIRST ORDERS (Dec 3): a new leader's first half hour. Five short steps, each paying cash the moment it is claimed, then a Founder's bonus.
  // FAST START: for a nation's first 60 minutes its operation cooldowns are 75% shorter, so there is always something to press.
  const GUIDE = { maxXp: 6000, fastMin: 60, fastCd: .75, fin: { cash: 2e6, xp: 300 }, steps: [
    { k: 'tax', ic: '💰', n: 'Collect your first taxes', d: 'Your people pay taxes every few minutes. This is your main income.', cash: 25e4, ok: (W, u, n) => (n.cnt || {}).tax > 0 },
    { k: 'ops', ic: '⚡', n: 'Run 3 more operations', d: 'Boost production, recruit troops, hold a rally: each one makes your nation stronger and earns experience.', cash: 4e5, ok: (W, u, n) => Object.keys(n.cnt || {}).filter(k => k !== 'tax' && n.cnt[k] > 0).length >= 3, prog: (W, u, n) => [Math.min(3, Object.keys(n.cnt || {}).filter(k => k !== 'tax' && n.cnt[k] > 0).length), 3] },
    { k: 'land', ic: '🌍', n: 'Claim a second province', d: 'Open the World map, tap empty land next to yours and settle it. More land means more people, money and score.', cash: 6e5, ok: (W, u, n) => hexesOf(W, u).length > 1 },
    { k: 'decide', ic: '📜', n: 'Make a decision', d: 'Your ministers bring you choices. Each answer changes your nation.', cash: 4e5, ok: (W, u, n) => (n.cnt || {}).decide > 0 },
    { k: 'research', ic: '🔬', n: 'Fund research', d: 'Technology unlocks tanks, aircraft, missiles and more.', cash: 4e5, ok: (W, u, n) => (n.cnt || {}).research > 0 }] };
  // Dec 5: a new nation's first two settles (in its first hour) can be made back to back, so a new leader sees the nation grow in the first minutes.
  const NEWWAR_MIN = 60, QUICK_SETTLE = { maxP: 2, min: 60 };
  const quickSettle = (W, n, u) => !!n && !n.ai && n.created && W.now - n.created < QUICK_SETTLE.min * MIN && hexesOf(W, u).length <= QUICK_SETTLE.maxP;
  const fastStart = (W, n) => n && !n.ai && n.created && W.now - n.created < GUIDE.fastMin * MIN ? GUIDE.fastCd : 0;
  function guideState(W, u) { const n = W.A[u]; if (!n || n.ai) return null; const g = n.guide || {}; if (g.fin || n.hideGuide || ((n.xp || 0) >= GUIDE.maxXp && !Object.keys(g).length)) return null;
    const steps = GUIDE.steps.map(s => ({ k: s.k, ic: s.ic, n: s.n, d: s.d, cash: s.cash, done: !!g[s.k] || !!s.ok(W, u, n), claimed: !!g[s.k], prog: s.prog && !g[s.k] ? s.prog(W, u, n) : null }));
    return { steps, all: steps.every(x => x.claimed), fin: GUIDE.fin, fastLeft: fastStart(W, n) ? n.created + GUIDE.fastMin * MIN - W.now : 0 }; }
  function guideClaim(W, u, k) { const n = W.A[u], st = guideState(W, u); if (!n || !st) fail('Your first orders are already complete.'); n.guide = { ...(n.guide || {}) };
    if (k === 'fin') { if (!st.all) fail('Finish every step first.'); n.guide.fin = W.now; n.cash += GUIDE.fin.cash; gainXP(W, u, GUIDE.fin.xp); log(n, `First orders complete: the Founder's bonus of ${money(GUIDE.fin.cash)} was paid.`, W); touch(W, u); return { msg: `🎉 Founder's bonus: +${money(GUIDE.fin.cash)} and experience. Your nation is on its way!`, guide: 'fin' }; }
    const s = st.steps.find(x => x.k === k); if (!s) fail('Unknown step.'); if (s.claimed) fail('You already claimed that reward.'); if (!s.done) fail('Finish that step first.');
    n.guide[k] = W.now; n.cash += s.cash; gainXP(W, u, 20); if (!(n.cnt || {}).decide && !(n.cards || []).length) n.nextCard = Math.min(n.nextCard || W.now, W.now); /* never leave the 'make a decision' step with nothing to decide */ touch(W, u); return { msg: `+${money(s.cash)} for "${s.n}".`, guide: k }; }
  const catchF = (W, u) => { try { return devAid(W, u); } catch (e) { return 0; } };
  function devAid(W, u) {
    if (!W._top || W._top.t !== W.now || W._top.n !== Object.keys(W.A).length) { let t = 0; for (const x of Object.keys(W.A)) t = Math.max(t, score(W, x)); W._top = { t: W.now, n: Object.keys(W.A).length, v: t }; }
    /* Dec 3: a stronger catch-up boost. It starts once a nation is under 60% of the leader's score and is at full strength at 10% or less:
       up to +100% tax revenue (was +50%, and only under 30%), up to +100% experience and up to 30% shorter action cooldowns. It fades as the nation catches up. */
    const top = W._top.v, me = score(W, u); if (!top || me >= top * CATCH.from || rogue(W, W.A[u])) return 0;
    return Math.round(clamp((CATCH.from - me / top) / (CATCH.from - CATCH.full), 0, 1) * catchX(W) * 100) / 100;
  }
  // a tax rise only reaches tax collections after it has been in place for 30 minutes (a cut counts at once), so the rate can't be spiked just for one collection
  const TAX_RAISE_MIN = 30, effTax = (W, n) => n.taxUp && W.now - n.taxUp.at < TAX_RAISE_MIN * MIN ? Math.min(n.tax, n.taxUp.from) : n.tax;
  // Dec 6 (owner's decision): GREAT-POWER TAX. Tax income above a daily level (default $1T a day) counts at a share (default 75%), so the richest nations grow a little slower.
  // Admin: config.richTaxAt (per day) and config.richTaxF (1 = off). taxIncome is per 10 minutes, so the daily level is divided by 144.
  const RICHTAX = { at: 1e12, f: .75 };
  function taxIncome(W, u) { const n = W.A[u], t = taxIncomeRaw(W, u) * (n && !n.ai ? wildTaxF(n) : 1); if (!n || n.ai) return t; const c = W.cfg || {}, at = (c.richTaxAt != null ? +c.richTaxAt : RICHTAX.at) / 144, f = c.richTaxF != null ? +c.richTaxF : RICHTAX.f;
    const fe = 1 - (1 - clamp(f, 0, 1)) * bigRamp(W); return fe < 1 && at > 0 && t > at ? at + (t - at) * fe : t; }
  // Dec 11: the parts of one tax collection, for the "why did my tax revenue change" window. Each value is the multiplier that part applies.
  function taxParts(W, u) { const n = W.A[u]; if (!n) return null; const g = GOV[n.gov], rk = rankOf(n.xp), nk = (nuked(W, n) && n.nuked.taxOk ? ((n.fallout || 0) > W.now ? .5 : (n.winter || 0) > W.now ? .85 : 1) : nukeF(W, n, 0, .5, .85)) * ((n.nukeTax || 0) > W.now ? 0 : 1);
    return { gdp: n.gdp || gdpTarget(W, u), rate: effTax(W, n), rateSet: n.tax, ap: 0.5 + n.approval / 100, gov: g.inc, trade: 1 + tradeVal(W, u) * .05 * (sanctioned(n) ? 0 : 1), rank: (1 + rk * RANK_TAX) * (1 + rk * .1), admin: adminF(W, u),
      min: 1 + UPG.min.list.treasury.f * minL(n, 'treasury'), event: W.m.tax, aid: 1 + devAid(W, u) * CATCH.tax, rogue: rogue(W, n) ? .8 : 1, nuke: nk, fx: fxMul(n, 'tax'), legend: 1 + legendF(n, 'treas'), wild: n.ai ? 1 : wildTaxF(n), net: taxIncome(W, u) }; }
  function taxIncomeRaw(W, u) { const n = W.A[u], g = GOV[n.gov]; const trade = (1 + tradeVal(W, u) * .05 * (sanctioned(n) ? 0 : 1)) * (1 + rankOf(n.xp) * RANK_TAX) * adminF(W, u); return (n.gdp || gdpTarget(W, u)) * effTax(W, n) / 100 / 150 * (0.5 + n.approval / 100) * g.inc * trade * (1 + UPG.min.list.treasury.f * minL(n, 'treasury')) * (1 + rankOf(n.xp) * .1) * W.cfg.income * W.m.tax * (1 + devAid(W, u) * CATCH.tax) * (rogue(W, n) ? .8 : 1) * (nuked(W, n) && n.nuked.taxOk ? ((n.fallout || 0) > W.now ? .5 : (n.winter || 0) > W.now ? .85 : 1) : nukeF(W, n, 0, .5, .85)) * ((n.nukeTax || 0) > W.now ? 0 : 1) * fxMul(n, 'tax') * (1 + legendF(n, 'treas')); }
  // SIZE UPKEEP (Dec 5): every province past the first 20 costs upkeep, and each one costs more than the one before, so the 100th province costs far more than the 21st.
  // Charged as a share of the nation's GDP every 10 minutes: share = k × (provinces − free)², capped. Big empires stay possible, they just get expensive.
  const SIZEUP = { free: 20, k: 4.6e-5, max: .6, base: .2 };
  const sizeOn = W => !(W.cfg && (W.cfg.sizeCost === false || W.cfg.chaos));
  const sizeShare = N => Math.min(SIZEUP.max, SIZEUP.k * Math.pow(Math.max(0, N - SIZEUP.free), 2));
  // Dec 6 (owner's decision): GREAT-POWER UPKEEP. Provinces past bigFrom (default 100) add their upkeep bigMult times over (default 2×); the cap rises with it.
  // Admin: config.bigFrom and config.bigMult (1 = off).
  const BIGUP = { from: 100, mult: 2 };
  const sizeShareW = (W, N) => { const c = (W && W.cfg) || {}, F = c.bigFrom != null ? +c.bigFrom : BIGUP.from, m = 1 + ((c.bigMult != null ? Math.max(1, +c.bigMult) : BIGUP.mult) - 1) * bigRamp(W); if (m <= 1 || N <= F) return sizeShare(N);
    const raw = s => SIZEUP.k * Math.pow(Math.max(0, s - SIZEUP.free), 2), base = raw(F); return Math.min(SIZEUP.max * m, Math.min(SIZEUP.max, base) + m * Math.max(0, raw(N) - base)); };
  const sizeCostH = (W, u, N) => { const n = W.A[u]; if (!n || n.ai || !sizeOn(W)) return 0; N = N == null ? provCountN(W, u) : N; let inc = 0; try { inc = taxIncomeRaw(W, u); } catch (e) { inc = (n.gdp || 0) / TICKS_PER_YEAR * SIZEUP.base; } const from = W.cfg && W.cfg.sizeFrom, ramp = from ? clamp(((W.now || Date.now()) - from) / (48 * HOUR), 0, 1) : 1; return Math.max(0, inc) * 6 * sizeShareW(W, N) * ramp; }; // per hour: that share of what the nation's taxes bring in (phased in over the first 48 hours)
  const spendPerTick = n => (n.gdp || 0) * budget(n).spend / 100 / TICKS_PER_YEAR * fxMul(n, 'spend');
  const overAt = n => maxHex(n);
  const bribeRecent = (n, now) => (n.bribes || []).filter(t => now - t < BRIBE.windowD * 864e5);
  const nukeRogue = (W, n) => !!n && !!n.nukeRogue && rogue(W, n);
  const bribeNeeded = (W, n) => !!n && (rogue(W, n) || sanctioned(n) || ['embargo', 'armsEmb', 'condemned'].some(k => (n[k] || 0) > W.now) || !!(n.frozen && n.frozen.until > W.now));
  const bribePrice = (W, n) => Math.round(Math.max(BRIBE.min, (n.cash || 0) * BRIBE.pct) * (rogue(W, n) ? BRIBE.rogueX : 1) * Math.pow(2, bribeRecent(n, W.now).length) / 1e5) * 1e5;
  const overstretch = n => { const at = overAt(n), x = isFinite(at) ? Math.max(0, hexN(n) - at) : 0; return { at, extra: x, cost: x ? Math.round(Math.max(2e5, (n.gdp || 0) * OVER.cost) * x) : 0, st: x ? OVER.st : 0, since: n.overSince || 0, rebelAt: n.overSince ? n.overSince + OVER.graceH * HOUR : 0 }; };
  const inspectFee = n => Math.round(Math.min(INSPECT.cap, INSPECT.base + (n.gdp || 0) * INSPECT.pct) * (n.warhead ? INSPECT.warhead : 1));
  const radOn = (W, n) => !!(n && ((n.rad && n.rad.until > W.now) || (n.rads || []).some(r => r.until > W.now)));
  // every radioactive cloud over a nation: one per province hit by a dirty bomb, plus the newest one (n.rad, which may be a nuclear accident)
  const radClouds = (W, n) => { const out = (n.rads || []).filter(r => r.until > W.now); if (n.rad && n.rad.until > W.now && !out.some(r => r.h === n.rad.h)) out.push(n.rad); /* one cloud per province */ return out; };
  const RAD_MAX = 5; // at most this many clouds drain a nation at once
  const armyF = n => 1 + ARMYUP.max * clamp(((n.troops || 0) - ARMYUP.from) / (ARMYUP.to - ARMYUP.from), 0, 1);
  const upkeep = (W, n) => ((n.troops || 0) * 8 * armyF(n) * (1 - UPG.infra.list.rail.f * infraF(n, 'rail')) + (n.reserve || 0) * UPG.reserve.upkeep + (n.ships || 0) * 120 + (n.air || 0) * 150 + (n.nuke ? NUKE.upkeep : 0) + 0) * W.m.upkeep * (1 - legendF(n, 'quart'));
  // one province's raw output before nation-wide bonuses (the same numbers production() adds up)
  // on the real-border map provinces differ a lot in size, so each one's land output scales with the square root of its area against the average province (half to double)
  let AREA0 = 0; const areaF = h => { if (!AREA0) { let t = 0, k = 0; for (const p of P) if (p && p.a > 0) { t += p.a; k++; } AREA0 = k ? t / k : 1; } const a = P[h] && P[h].a; return a > 0 ? clamp(Math.sqrt(a / AREA0), .5, 2) : 1; };
  function hexRaw(W, n, h) { const pr = P[h], q = { food: 0, oil: 0, steel: 0, goods: 0 }; let dk = 1 + DEV.prod * devLvl(n, h);
    if (h == n.cap) { for (const k in CAPP) q[k] += CAPP[k]; } else { const t = TYPE[pr.t] || TYPE.P; for (const k in t.p) q[k] += t.p[k]; }
    if (pr.r) q.food += 5; if (pr.m) q.steel += 4; if (pr.co) q.goods += 3;
    if ((W.DIS || []).some(x => x.h == h && x.until > W.now)) dk *= .3; // a disaster zone produces little until it recovers
    if (W.NCT && W.NCT[h]) dk *= 1 + Math.min(.05, +W.NCT[h] || 0); // Dec 12: casino tourism. A busy nation casino lifts its own province's output a little (at most +5%)
    { const sl = specOn(W) ? specLvl(n, h) : 0; if (sl) { const K = specOf(h); if (K.res) q[K.res] = q[K.res] * (1 + SPEC_RES * sl) + 2 * sl; } }
    if (pr.a > 0 && h != n.cap) { const f = areaF(h); if (f !== 1) for (const k in q) q[k] *= f; } // real-border map: a bigger province yields more (the capital always yields its full amount)
    if (realF(W, 'realRes')) { const ds = depAt(h); if (ds) for (const D of ds) q[D.res] += D.q; } climProv(W, h, q); // real deposits and the climate (Dec 5)
    { const zk = zoneOn(W) ? zoneOf(n, h) : null; if (zk) { const Z = ZONE.kinds[zk]; if (Z.all) for (const k in q) q[k] *= Z.all; if (Z.out) for (const k in Z.out) q[k] *= Z.out[k]; } }
    if (legacy(n, h)) { const ly = W.cfg && W.cfg.legacyYield != null ? clamp(+W.cfg.legacyYield || 0, 0, 1) : .75; if (ly !== 1) for (const k in q) q[k] *= ly; }
    for (const k in q) q[k] *= dk; return q; }
  function prodMul(W, u) { const n = W.A[u], m = (1 + CATCH.prod * Math.min(1, catchF(W, u))) * (1 + rankOf(n.xp) * .1) * (1 + soft(n.infra, 10) * .05) * W.cfg.income * adminF(W, u) * (1 + TALL.prod * tallLvl(W, u)) * (1 + UPG.infra.list.grid.f * infraF(n, 'grid')), pf = fxMul(n, 'prod');
    return k => m * pf * realPF(W, u, k) * (k === 'food' ? W.m.food * (radOn(W, n) && n.rad.acc ? NUKEACC.crops : 1) : k === 'oil' ? W.m.oil : 1); }
  function production(W, u) {
    const n = W.A[u]; const p = { food: 0, oil: 0, steel: 0, goods: 0, mun: 0 };
    for (const h of hexesOf(W, u)) { const q = hexRaw(W, n, h); for (const k in q) p[k] += q[k]; }
    const f = prodMul(W, u); for (const k in p) p[k] = Math.round(p[k] * f(k));
    return p;
  }
  // everything the Territories page shows about one of your provinces
  function provInfo(W, u, h) { const n = W.A[u], o = W.OWN[h], pr = P[h], f = prodMul(W, u), q = hexRaw(W, n, h), y = {}; let val = 0;
    for (const k in q) { y[k] = Math.round(q[k] * f(k) * 10) / 10; val += y[k] * RES[k].p; }
    const cap = !!(o && o.cap) || +h === +n.cap, outHere = !!(n.outposts && n.outposts[h]), outNear = !outHere && land(h).some(k => n.outposts && n.outposts[k] && owner(W, k) === u);
    const km = cap || !P[n.cap] ? 0 : Math.round(kmBetween(+h, +n.cap)), gk = cap || !P[n.cap] ? 0 : Math.round(govKm(W, u, h)), leg = legacy(n, h), far = !cap && !outHere && !leg && gk > OVER.farKm;
    const sk = cap ? 0 : Math.round(supplyKm(W, u, h)), sz = cap || (n.ai && n.ai.boss) ? 1 : sk <= SUPPLY.full ? 1 : sk <= SUPPLY.mid ? SUPPLY.midF : SUPPLY.farF, sf = supplyF(W, u, h);
    const def = holdF(W, n, h) * terrainF(h, 'land') * outpostDef(W, n, h) * sf * (cap ? ((n.capMoved || 0) + CAPMOVE.fortH * HOUR > W.now ? 1.15 : 1.5) : spreadF(W, u));
    return { h, cap, dev: devLvl(n, h), type: cap ? 'Capital' : (TYPE[pr.t] || TYPE.P).n, mtn: !!pr.m, river: !!pr.r, coast: !!pr.co, y, val: Math.round(val * 6), km, gk, far, outHere, outNear, leg,
      def: Math.round(def * 100) / 100, sk, sf, sz, opl: opLvl(n, h), admin: provAdmin(W, u, h), core: !!o && (W.now - o.ts) / 864e5 >= coreDays(W, u), ageD: o ? (W.now - o.ts) / 864e5 : 0, loyal: loyalF(n, h), nearOut: nearOutpost(n, h),
      dis: (W.DIS || []).some(x => x.h == h && x.until > W.now), unrest: ((n.unrest || {})[h] || 0) > W.now, conq: !!(n.conq && n.conq[h]) }; }
  const consumption = n => ({ food: Math.round(n.pop / 1000 * .25), oil: Math.round(((n.troops || 0) / 100 * .5 + (n.ships || 0) * .5 + (n.air || 0) * .4 + (n.tanks || 0) * .05 + n.infra * .5) * fxMul(n, 'oil')), steel: Math.round((n.ships || 0) * STEELUP.ship + (n.air || 0) * STEELUP.air + (n.tanks || 0) * STEELUP.tank), goods: Math.round(n.pop / 1000 * .05), mun: 0 });
  const popCap = (W, u) => (provCountN(W, u) * 150000 + devTotal(W, u) * DEV.pop + zonePop(W, u)) * (1 + soft(W.A[u].infra, 10) * .05);
  // World market. Prices follow the last 6 hours of net trading by all nations, but each nation's own net counts for at most
  // a share of the market depth, so no single nation can push a price beyond about ×2.1 or ×0.47. Big orders pay the price along the way
  // (not the price before the order), so buying and immediately selling back always loses the market fee.
  // market depth grows with the world: more land held means bigger stockpiles and a deeper market
  const mktK = W => 4000 + 120 * Object.keys(W.OWN || {}).length, mktMult = (W, net) => clamp(Math.exp(net / mktK(W)), .4, 3);
  function mktNets(W, r, skip) { let other = 0, mine = 0; const since = W.now - 6 * HOUR;
    const cap = mktK(W) * .75; for (const [u, n] of Object.entries(W.A)) { let v = 0; for (const t of n.trades || []) if (t.t > since && t.r === r) v += t.q; v = clamp(v, -cap, cap); if (u === skip) mine = v; else other += v; }
    return { other, mine }; }
  // FINITE WORLD MARKET (an admin switch). The market holds a real stock of each commodity: selling adds to it, buying takes from it,
  // and an empty market sells nothing. Foreign suppliers deliver part of the world's shortfall every 10 minutes (only while the
  // stock is below its normal level; a commodity the world makes enough of gets a small trickle instead), computer nations sell their surplus into it, and each nation can import only so much in 24 hours.
  // Food has an emergency import at a steep price, for a nation that is about to run out, so a shortage hurts but never kills.
  const MKT = { glutAt: 2, glutH: .05, glutR: { oil: { at: 1, h: .06 } } /* Dec 11 (owner): oil is meant to be scarce, so foreign buyers take any oil above its normal level */, refH: 24, cap: 4, sup: .4, trickle: .25, elast: .75, pmin: .55, pmax: 4, limPad: .1, emerX: 3, emerH: 24, emerLow: 12, histH: 168,
    floor: { food: 2e5, oil: 1e5, steel: 1e5, goods: 6e4, mun: 4000 }, perHex: { food: 500, oil: 400, steel: 400, goods: 150, mun: 8 }, limMin: { food: 40000, oil: 8000, steel: 8000, goods: 8000, mun: 150 } };
  const mkOn = W => !!(W && W.MK && W.MK.on && W.MK.stock);
  function mktDemand(W) { if (W._mkd && W._mkd.t === W.now) return W._mkd; const c = {}, p = {}; let munCap = 0; for (const r in RES) { c[r] = 0; p[r] = 0; }
    for (const u in W.A) { const n = W.A[u]; if (!n || n.cap == null || (n.ai && n.ai.boss)) continue; /* the Rising Power is not part of the market: its backers supply it, so its huge army no longer inflates demand and prices */ const cc = consumption(n), pp = production(W, u); for (const r in RES) { c[r] += cc[r] || 0; p[r] += pp[r] || 0; } munCap += MUN.cap(n); }
    const ref = {}; for (const r in RES) ref[r] = Math.round(Math.max(MKT.floor[r], (r === 'mun' ? munCap * .2 : Math.max(c[r], p[r]) * 6 * MKT.refH)));
    return (W._mkd = { t: W.now, c, p, ref }); }
  const mkRef = (W, r) => (W.MK && W.MK.ref && W.MK.ref[r]) || mktDemand(W).ref[r];
  const mkStock = (W, r) => Math.max(0, (W.MK.stock && W.MK.stock[r]) || 0);
  const mkMul = (W, r, s) => clamp(Math.pow(mkRef(W, r) / Math.max(s, mkRef(W, r) * .01), MKT.elast), MKT.pmin, MKT.pmax);
  const mkRoomSell = (W, r) => Math.max(0, Math.floor(mkRef(W, r) * MKT.cap - mkStock(W, r)));
  const mkSup = W => (W.MK && W.MK.sup != null ? W.MK.sup : MKT.sup);
  function mkLimit(W, u, r) { const n = W.A[u], need = Math.max(0, (consumption(n)[r] || 0) - (production(W, u)[r] || 0)); const lo = Math.min(1.1, mkSup(W) + MKT.limPad), full = mkOn(W) ? clamp((mkStock(W, r) / Math.max(1, mkRef(W, r)) - .5) / .5, 0, 1) : 1; // a well-stocked market is not rationed: the limit tightens only as the stock falls below its normal level
    return Math.round((MKT.limMin[r] + hexesOf(W, u).length * MKT.perHex[r] + need * 144 * (lo + (1.1 - lo) * full)) * (1 + UPG.lvl.list.store.imp * lvlL(n, 'store') + UPG.infra.list.ports.imp * infraF(n, 'ports')) * (1 + mkOver(W, r))); }
  // Dec 4: a market holding more than its normal level lets everyone import more: up to double the limit when the stock is 50% or more above normal. The extra shrinks back as the surplus is bought up.
  const mkOver = (W, r) => mkOn(W) ? clamp((mkStock(W, r) / Math.max(1, mkRef(W, r)) - 1) / .5, 0, 1) : 0;
  function mkUsed(W, n, r) { const since = W.now - 24 * HOUR; let v = 0; for (const t of n.mbuy || []) if (t.t > since && t.r === r) v += t.q; return v; }
  const mkLeft = (W, u, r) => Math.max(0, mkLimit(W, u, r) - mkUsed(W, W.A[u], r));
  function mkNoteBuy(W, n, r, q) { const since = W.now - 24 * HOUR, L = (n.mbuy || []).filter(t => t.t > since), top = L.find(t => t.r === r && W.now - t.t < HOUR); if (top) top.q += q; else L.unshift({ t: W.now, r, q }); n.mbuy = L.slice(0, 130); }
  // emergency food: only when your food would run out within 12 hours; it fills you up to a day's worth, at three times the price
  const emerNeed = n => Math.max(1000, (consumption(n).food || 0) * 6);
  const emerRoom = (W, u) => { const n = W.A[u]; if (!n || (n.res.food || 0) >= emerNeed(n) * MKT.emerLow) return 0; return Math.max(0, Math.floor(emerNeed(n) * MKT.emerH - (n.res.food || 0))); };
  const emerUnit = (W, u) => RES.food.p * (W.m.price.food || 1) * MKT.emerX * spreads(W, u).buy;
  function mkHist(W) { const M = W.MK; M.hist = M.hist || []; const last = M.hist[M.hist.length - 1]; if (last && W.now - last.t < HOUR) return false;
    M.hist.push({ t: W.now, s: { ...M.stock }, p: prices(W) }); if (M.hist.length > MKT.histH) M.hist.splice(0, M.hist.length - MKT.histH); return true; }
  // runs from the world loop: primes an empty market, then delivers the foreign suppliers' share every 10 minutes
  function mktTick(W) { const M = W.MK; if (!M || !M.on) return 0; const d = mktDemand(W);
    if (!M.stock) { M.ref = { ...d.ref }; M.stock = {}; for (const r in RES) M.stock[r] = Math.round(d.ref[r] * (M.prime || 1)); M.t = W.now; M.primed = W.now; M.hist = []; M.del = {}; mkHist(W); return 2; }
    let k = Math.floor((W.now - (M.t || W.now)) / TICK); if (k <= 0) return 0; M.t = k > 144 ? W.now : M.t + k * TICK; k = Math.min(k, 144);
    const sup = mkSup(W); M.del = M.del || {}; M.ref = { ...d.ref };
    for (const r in RES) { const short = Math.max(0, d.c[r] - d.p[r]); let s = M.stock[r] || 0; const s0 = s;
      for (let i = 0; i < k; i++) if (s < d.ref[r]) s = Math.min(d.ref[r], s + (short > 0 ? sup * short : MKT.trickle * d.ref[r] / 144));
      /* foreign buyers: when a stock is more than twice its normal level, they take 5% of the excess every hour (oil: anything above its normal level, 6% an hour), so a glut clears and the price recovers */
      const s1 = s, gR = MKT.glutR[r] || {}, gAt = gR.at != null ? gR.at : MKT.glutAt, gH = gR.h != null ? gR.h : MKT.glutH; for (let i = 0; i < k; i++) { const over = s - d.ref[r] * gAt; if (over > 0) s -= over * gH / 6; else break; }
      M.stock[r] = Math.round(s); M.del[r] = Math.round((M.del[r] || 0) + s1 - s0); M.out = M.out || {}; M.out[r] = Math.round((M.out[r] || 0) + s1 - s); }
    return mkHist(W) ? 2 : 1; }
  function prices(W) { const p = {}; for (const k in RES) { const m_ = mkOn(W) ? mkMul(W, k, mkStock(W, k)) : mktMult(W, mktNets(W, k, null).other); p[k] = Math.round(RES[k].p * m_ * (W.m.price[k] || 1)); } return p; }
  // average price multiplier for an order of q units (+ buy, − sell) by nation u, integrated along the price path
  function orderMult(W, u, r, q) { if (mkOn(W)) { const s = mkStock(W, r), q_ = q > 0 ? Math.min(q, s) : q, N = 40; let sum = 0; for (let i = 0; i < N; i++) sum += mkMul(W, r, s - q_ * (i + .5) / N); return sum / N; }
    const { other, mine } = mktNets(W, r, u), cap = mktK(W) * .75, N = 60; let sum = 0;
    for (let i = 0; i < N; i++) sum += mktMult(W, other + clamp(mine + q * (i + .5) / N, -cap, cap)); return sum / N; }
  // price multiplier at the very end of an order of q units, relative to the price before it (for "sensible max" buttons)
  function orderEdge(W, u, r, q) { if (mkOn(W)) { const s = mkStock(W, r); return mkMul(W, r, s - (q > 0 ? Math.min(q, s) : q)) / mkMul(W, r, s); }
    const { other, mine } = mktNets(W, r, u), cap = mktK(W) * .75; return mktMult(W, other + clamp(mine + q, -cap, cap)) / mktMult(W, other + mine); }
  function spreads(W, u) { const n = W.A[u]; const sp = sanctioned(n) ? .3 : 0, tb = Math.min(tcap(n), traders(W, u).length) * .03 * (sanctioned(n) ? 0 : 1) * W.m.tradeMul; const inf = Math.max(0, (n.infl || 0) - 3) / 200; const lx = fxAdd(n, 'spread'), cf = curF(W, n); return { buy: Math.max(1.02 + sp + inf, 1.08 + sp - tb - W.m.spread + inf - lx) * cf, sell: Math.min(.98 - sp, .92 - sp + tb + W.m.spread + lx) * cf }; } // trade bonuses narrow the fee but can never cross it: buying and selling straight back always loses at least 4%
  const maxBorrow = (n, W0) => { const W_ = W0 || { now: Date.now() }; return Math.max(0, (n.gdp || 0) * CREDIT.cap[rating(W_, n)] - (n.debt || 0)); };

  // ---------- costs ----------
  const troopCap = n => Math.floor((n.pop || 0) * ((n.laws || []).includes('conscription') ? .06 : .04));
  const recruitBatch = n => Math.round(Math.max(20, Math.round(40 + soft(n.pop * .0012, 600))) * ((n.laws || []).includes('conscription') ? 1.5 : 1)); // bigger nations recruit more, with diminishing returns
  const hexN = n => Object.keys(n.hexes || {}).length;
  const navyBatch = n => 2 + Math.floor(rankOf(n.xp) / 2) + Math.floor(hexN(n) / 6);
  const airBatch = n => 3 + Math.floor(rankOf(n.xp) / 2) + Math.floor(hexN(n) / 5);
  const tankBatch = n => 2 * airBatch(n) + Math.floor(recruitBatch(n) / 250); // tanks per Build Tanks operation
  const TANK = { cash: 1e5, steel: 20, oil: 10, tech: 2 };
  const spyCap = n => 5 + rankOf(n.xp) * 3;
  const expandCost = (W, u) => Math.round(8e4 * Math.pow(Math.max(1, hexesOf(W, u).length), 1.35));
  const topTech = W => { let t = 0; for (const x of Object.values(W.A)) t = Math.max(t, x.tech || 0); return t; };
  const catchUp = (W, n) => { if (rogue(W, n)) return 1.5; const top = topTech(W); return n.tech < top ? .5 + .5 * (n.tech + 1) / (top + 1) : 1; }; // rogue states face a technology blockade // known technology is cheaper to copy
  // above tech 200 every level costs 3% more than the last on top of the normal curve (×19 at 300, ×84 at 350), so superweapons, domes and nukes take real, sustained work
  const RES_SLOW = { from: 200, per: 1.03 }, resSlow = t => Math.pow(RES_SLOW.per, Math.max(0, t - RES_SLOW.from));
  const researchCost = (W, n, u) => Math.round(catchCut(W, u) * 5e4 * Math.pow(n.tech + 1, 1.6) * resSlow(n.tech) * (GOV[n.gov].res > 1 ? .85 : 1) * W.m.research * catchUp(W, n) * fxMul(n, 'research') * (1 - UPG.min.list.science.f * minL(n, 'science')) * (1 - UPG.infra.list.uni.f * infraF(n, 'uni')));
  const maxTrain = n => 10 + rankOf(n.xp) * 5;
  const infraCost = (n, W, u) => Math.round(6e4 * Math.pow(n.infra + 1, 1.5) * cheap(n) * catchCut(W, u));
  const fortCost = (n, W, u) => Math.round(1e5 * Math.pow(n.fort + 1, 1.5) * cheap(n) * catchCut(W, u));
  const rallyCost = n => Math.round(2e4 + n.pop * .05);
  const campaignCost = n => Math.round(5e4 + n.pop * .1);
  const streakMult = c => c % 7 === 0 ? 2.5 : 1 + .15 * (Math.min(c, 6) - 1); // grows to ×1.75, with a ×2.5 bonus every 7th day
  const dailyGrant = n => 2e5 * (1 + rankOf(n.xp) * .5);
  const left = (W, n, k) => Math.max(0, ((n.cd && n.cd[k]) || 0) - W.now);

  // ---------- territory ----------
  // settling: bordering land (or across a narrow sea with warships) at the normal price; anywhere else costs 1.5x plus 1x per 2,500 km
  // Dec 8: NEWCOMER PRICE. A nation under NEWB.days old with at most NEWB.maxP provinces settles land at NEWB.off off, so new players can get going while the big empires shed land.
  const NEWB = { days: 7, maxP: 30, off: .5 };
  const newbOf = (W, u) => { const n = W.A[u]; return !!n && !n.ai && n.created > 0 && (W.now || Date.now()) - n.created < NEWB.days * 864e5 && landCount(W, u) <= NEWB.maxP; };
  function settleCost(W, u, h) { const nb = newbOf(W, u), m = nb ? 1 - NEWB.off : 1, base = Math.round(expandCost(W, u) * m); if (expandTargets(W, u).includes(h)) return { cash: base, far: false, km: 0, newb: nb };
    let km = Infinity; for (const k of hexesOf(W, u)) km = Math.min(km, kmBetween(k, h)); km = isFinite(km) ? Math.round(km) : 0; const x = 2 + km / 1000; /* far-away land is very expensive */ return { cash: Math.round(base * x), far: true, km, x, newb: nb }; }
  // Dec 10: land freed by a nation at its land limit is occupied for OCC_H hours: nobody can settle it or plant an outpost on it until then. Stored on the attacker as n.occ[h] = until.
  const OCC_H = 24;
  const occUntil = (W, h) => { let t = 0; for (const m of Object.values(W.A)) { const x = m && m.occ && m.occ[h]; if (x > t) t = x; } return t > W.now ? t : 0; };
  const occMark = (W, u, h) => { const n = W.A[u]; if (!n) return; const now = W.now; n.occ = Object.fromEntries(Object.entries(n.occ || {}).filter(([, t]) => t > now)); n.occ[h] = now + tq(W, OCC_H * HOUR); };
  function expandTargets(W, u) { const n = W.A[u], ships = (n && n.ships) || 0; const t = new Set(); for (const h of hexesOf(W, u)) { for (const k of land(h)) if (!W.OWN[k]) t.add(k); if (ships > 0 && isCoastal(h)) for (const k of sea(h)) if (!W.OWN[k]) t.add(k); } return [...t].filter(k => !occUntil(W, k) && !resvHeld(W, k, u)); }
  // where a new nation may start: unclaimed land at least 2 provinces from any nation. When the map fills up, the rule relaxes
  // (1 province away, then any unclaimed land), and when every province is taken the AI nation with the most land gives up an outer
  // province, so a new player can always join.
  // Dec 11: SEASON SPOT RESERVATIONS. Before a fresh season, leaders reserve the province they will start in. W.RESV = { province: leader } and the
  // holds end at W.RESVT. Until then nobody else may found there or next to it, and nobody may settle or claim the reserved province itself.
  // (In the browser other leaders' reservations arrive as '~', so who reserved where stays private.)
  const resvOf = (W, h) => (W.RESV && W.RESV[h] && W.now < W.RESVT) ? W.RESV[h] : null;
  const resvHeld = (W, h, u) => { const r = resvOf(W, h); return r && r !== u ? r : null; };
  const resvWhy = (W, h, u) => resvHeld(W, h, u) ? `${pname(h)} is reserved for a leader who has not arrived yet. It opens in ${fmtT(W.RESVT - W.now)}.` : '';
  function nearSet(h, dist) { const seen = new Set([+h]); let fr = [+h]; for (let d = 0; d < dist; d++) { const nx = []; for (const x of fr) for (const k of nbrs(x)) if (!seen.has(k)) { seen.add(k); nx.push(k); } fr = nx; } return seen; }
  function startClear(W, h, dist, u) { if (!P[h] || W.OWN[h] || resvHeld(W, h, u)) return false; if (!dist) return true; const seen = nearSet(h, dist); for (const k of seen) if (W.OWN[k] || resvHeld(W, k, u)) return false; return true; }
  const startStrict = (W, h) => startClear(W, h, 2);
  function startDist(W) { if (W._sd != null && W._sdOwn === W.OWN) return W._sd; let sd = -1; for (const dist of [2, 1, 0]) { if (P.some((p, h) => startClear(W, h, dist))) { sd = dist; break; } } W._sd = sd; W._sdOwn = W.OWN; return sd; }
  // when every province is taken: first a nation over its administration capacity gives land (it loses no output), then the AI nation with the most land,
  // and when there are neither (all AI off), the biggest nation gives up one of its least-developed outer provinces, so a new player can always join
  const CEDE = { minKeep: 6, pool: 3 };
  function cedeDonor(W) { let best = null, bx = 0; for (const [u, n] of Object.entries(W.A)) { if (n.ai && n.ai.boss) continue; const x = hexesOf(W, u).length - maxHex(n); if (x > bx) { bx = x; best = u; } } if (best) return best; let bn = 2; for (const [u, n] of Object.entries(W.A)) { if (!n.ai || n.ai.boss) continue; const c = hexesOf(W, u).length; if (c > bn) { bn = c; best = u; } } if (best) return best;
    bn = CEDE.minKeep - 1; for (const [u, n] of Object.entries(W.A)) { if (n.ai && n.ai.boss) continue; const c = hexesOf(W, u).length; if (c > bn) { bn = c; best = u; } } return best; }
  const cedeSoft = (W, d) => { const n = W.A[d]; return !!n && !n.ai && hexesOf(W, d).length <= maxHex(n); }; // the biggest-nation fallback: a player who is not over capacity
  function cedePool(W, d) { const n = W.A[d], cap = n.cap; return new Set(hexesOf(W, d).filter(h => +h !== +cap).sort((a, b) => devLvl(n, a) - devLvl(n, b) || (P[cap] ? kmBetween(b, cap) - kmBetween(a, cap) : 0)).slice(0, CEDE.pool).map(Number)); }
  // Dec 5: new players may start on any unclaimed province that borders no nation (one province clear). Two clear provinces were required while the world was
  // empty enough, but the Americas and Europe are now full of nations, so that rule left new players only scattered spots in Asia and Africa.
  function startOk(W, h, u) { if (u && P[h] && !W.OWN[h] && resvOf(W, h) === u) return true; /* your reserved spot is always yours */ const sd = startDist(W); if (sd === 2 && startClear(W, h, 1, u)) return true; if (sd >= 0) return startClear(W, h, sd, u); const d = cedeDonor(W); if (!d || !P[h]) return false; const o = W.OWN[h]; if (!o || o.u !== d || +h === +W.A[d].cap) return false; return cedeSoft(W, d) ? cedePool(W, d).has(+h) : true; }
  // land you've held a long time and invested in is much harder to take: +5% per day held (up to +100% after 20 days), +15% per development level
  const holdF = (W, n, h) => (1 + Math.min(1, hexAge(W, h) * .05)) * (1 + devLvl(n, h) * .15);
  function hexAge(W, h) { const o = W.OWN[h]; if (!o) return 0; const ts = o.cap ? W.A[o.u].created : o.ts; return (W.now - ts) / (24 * HOUR); }
  // ---------- reach: any enemy province can be attacked; distance makes it weaker and costlier ----------
  // landmasses: provinces joined by land borders. Same landmass = the army can march there; another one = it must go by ship.
  const COMP = (() => { const c = new Array(P.length).fill(-1); let id = 0; for (let i = 0; i < P.length; i++) { if (c[i] >= 0) continue; const st = [i]; c[i] = id; while (st.length) { const x = st.pop(); for (const y of land(x)) if (c[y] < 0) { c[y] = id; st.push(y); } } id++; } return c; })();
  const kmBetween = (a, b) => { if (!P[a] || !P[b]) return 0; /* Dec 6: a missing province no longer crashes the page */ const r = Math.PI / 180, A = P[a].c, B = P[b].c; const s2 = Math.sin((B[1] - A[1]) * r / 2) ** 2 + Math.cos(A[1] * r) * Math.cos(B[1] * r) * Math.sin((B[0] - A[0]) * r / 2) ** 2; return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(s2))); };
  function reach(W, u, h) {
    const mine = hexesOf(W, u); if (!mine.length) return null;
    if (land(h).some(k => owner(W, k) === u)) return { rt: 'land', km: 0 };
    if (sea(h).some(k => owner(W, k) === u && isCoastal(k))) return { rt: 'sea', km: 0 };
    let km = Infinity, same = false; for (const k of mine) { km = Math.min(km, kmBetween(k, h)); if (COMP[k] === COMP[h]) same = true; }
    const n_ = W.A[u], st = n_ && n_.outposts ? Object.keys(n_.outposts).some(o => owner(W, +o) === u && kmBetween(+o, h) <= OUTPOST.stageKm) : false; // staged from an outpost: no distance penalty
    let via; if (!st) { const b = basesFor(W, u).find(a => a !== owner(W, h) && hexesOf(W, a).some(k => kmBetween(+k, h) <= OUTPOST.stageKm)); if (b) via = { base: W.A[b].name }; else if (csgOn(W, u, owner(W, h)) && coastOf(W, owner(W, h)).some(k => kmBetween(+k, h) <= CSG.km)) via = { csg: 1 }; }
    return { rt: same ? 'march' : 'ocean', km: st || via ? 0 : Math.round(km), staged: st || !!via || undefined, ...(via || {}) };
  }
  // BASING RIGHTS (Dec 3): an ally, or a member of your alliance, can let you stage attacks from their land. An attack on a province within outpost range of theirs launches with no distance penalty.
  const basesFor = (W, u) => { const c = W._bf || (W._bf = {}); if (c[u]) return c[u]; return c[u] = W.cfg.basing === false ? [] : Object.keys(W.A).filter(a => a !== u && W.A[a].basing && W.A[a].basing[u] && friendOf(W, u, a)); };
  function basingSet(W, u, v, on) { const n = W.A[u], t = W.A[v]; if (!n) fail('Found a nation first.'); if (!t || v === u) fail('Unknown nation.'); if (W.cfg.basing === false) fail('Basing rights are switched off.');
    if (on && !friendOf(W, u, v)) fail(`Only an ally or a member of your alliance can be given basing rights.`); n.basing = n.basing || {}; if (on) n.basing[v] = W.now; else delete n.basing[v]; W._bf = null; touch(W, u, v);
    note(W, v, 'diplo', on ? `🛬 ${n.name} granted you basing rights: your attacks on provinces within ${num(OUTPOST.stageKm)} km of their land now launch from there, with no distance penalty.` : `${n.name} withdrew your basing rights.`);
    return { msg: on ? `${t.name} may now stage attacks from your land.` : `${t.name} can no longer stage attacks from your land.` }; }
  // CARRIER ON STATION (Dec 3): a nation with a Supercarrier can park the group off the coast of a nation it is at war with. After the sail it works as a forward airbase:
  // air strikes on that nation hit harder and lose fewer aircraft, and invasions of provinces near that coast launch with no distance penalty.
  const CSG = { sailMin: 30, km: 1500, air: 1.15, lost: .85 };
  const csgOn = (W, u, v) => { const n = W.A[u], c = n && n.csg; return !!(c && v && c.v === v && c.t <= W.now && ((n.pu || {}).carrier || 0) > 0 && atWar(W, u, v)); };
  function csgSet(W, u, v) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!v) { if (!n.csg) fail('Your carrier group is already in port.'); delete n.csg; touch(W, u); return { msg: 'Your carrier group is sailing home.' }; }
    const t = W.A[v]; if (!t || v === u) fail('Unknown nation.'); if (!(((n.pu || {}).carrier || 0) > 0)) fail('You need a Supercarrier (Projects & Prestige page) to put a carrier group on station.');
    if (!atWar(W, u, v)) fail(`You are not at war with ${t.name}.`); if (!coastOf(W, u).length) fail('Your carriers need a coastal province to sail from.'); if (!coastOf(W, v).length) fail(`${t.name} has no coast to reach from the sea.`);
    if (n.csg && n.csg.v === v) fail(`Your carrier group is already ${n.csg.t > W.now ? 'on its way there' : 'on station there'}.`);
    n.csg = { v, t: W.now + tq(W, CSG.sailMin * MIN) }; touch(W, u, v); note(W, v, 'attack', `🚢 ${n.name}'s carrier strike group is sailing for your coast.`);
    return { msg: `Your carrier group will be on station off ${t.name} in ${fmtT(n.csg.t - W.now)}.` }; }
  // COORDINATED OFFENSIVE (Dec 3): when allies or alliance members have hit the same nation in the last 30 minutes, your own invasion or strike is 10% stronger for each of them, up to 30%.
  const COORD = { min: 30, per: .1, max: .3 };
  // Dec 6: a joint operation is announced to the world, and every partner earns experience (once per partner and target every 10 minutes)
  function jointNews(W, u, v, CO) { const d = W.A[v], me = W.A[u]; if (!d || !me) return; d.jn = d.jn || {}; const hb = d.hitBy || {};
    const ps = Object.keys(hb).filter(a => a !== u && W.A[a] && W.now - hb[a] < COORD.min * MIN && friendOf(W, u, a)); if (!ps.length) return;
    const key = [u, ...ps].sort().join('|'); if (W.now - (d.jn[key] || 0) < 10 * MIN) return; for (const k of Object.keys(d.jn)) if (W.now - d.jn[k] > HOUR) delete d.jn[k]; d.jn[key] = W.now;
    news(W, u, `🤝 Joint operation: ${[me.name, ...ps.map(a => W.A[a].name)].join(' and ')} struck ${d.name} together.`); gainXP(W, u, 5); for (const a of ps) { gainXP(W, a, 5); note(W, a, 'war', `🤝 ${me.name} joined your attack on ${d.name}: a joint operation. Both of you hit harder while you strike within ${COORD.min} minutes of each other.`); touch(W, a); } }
  const coordF = (W, u, v) => { const hb = W.cfg.coord === false ? null : (W.A[v] || {}).hitBy; if (!hb) return { f: 1, who: [] }; const who = Object.keys(hb).filter(a => a !== u && W.A[a] && W.now - hb[a] < COORD.min * MIN && friendOf(W, u, a)); return { f: 1 + Math.min(COORD.max, COORD.per * who.length), who: who.map(a => W.A[a].name) }; };
  // airborne invasions: when the only way in is by sea and the fleet can't do it (no warships, or no coast), aircraft can fly troops in instead
  const AIRBORNE = { tech: 4, min: 20, per: 10, str: .6, costX: 1.6 };
  // Dec 6: PARATROOPERS drop behind enemy lines onto a province that doesn't border you. They hold it for 2 hours: link up with them (take a
  // province next to it, or build an outpost there) and it is yours for good, otherwise they pull out and it goes back.
  // NAVAL LANDING: a beach assault from warships on any enemy coastal province, with naval gunfire support.
  const PARAX = { tech: 50, rank: 3, min: 20, holdH: 2, cdMin: 60, km: 3500, str: 1.4 }, LANDX = { tech: 30, rank: 2, ships: 20, cdMin: 60, str: 1.35 };
  const nearKm = (W, u, h) => { let km = Infinity; for (const k of hexesOf(W, u)) km = Math.min(km, kmBetween(+k, +h)); return isFinite(km) ? km : 0; };
  function modeWhy(W, u, h, mode) { const me = W.A[u]; if (!me) return 'Found a nation first.'; h = +h;
    if (mode === 'para') { if ((me.tech || 0) < PARAX.tech) return `Paratroopers need tech level ${PARAX.tech}.`; if (rankOf(me.xp) < PARAX.rank) return `Paratroopers need the rank of ${RANKS[PARAX.rank][1]}.`;
      if ((me.air || 0) < PARAX.min) return `Paratroopers need at least ${PARAX.min} aircraft to fly them in.`; if (W.OWN[h] && W.OWN[h].cap) return 'Paratroopers cannot take a capital.';
      if (land(h).some(k => owner(W, k) === u)) return 'This province borders you: send an ordinary invasion instead.'; const km = nearKm(W, u, h); if (km > PARAX.km) return `Too far: paratroopers can drop up to ${num(PARAX.km)} km from your land (this is ${num(Math.round(km))} km).`;
      if (left(W, me, 'para')) return `Your paratroopers are regrouping: ${fmtT(left(W, me, 'para'))}.`; return null; }
    if (mode === 'landing') { if ((me.tech || 0) < LANDX.tech) return `Naval landings need tech level ${LANDX.tech}.`; if (!isCoastal(h)) return 'That province has no beach to land on.'; if (!hasCoast(W, u)) return 'You need a coastal province to launch a landing from.';
      if ((me.ships || 0) < LANDX.ships) return `A naval landing needs at least ${LANDX.ships} warships (you have ${me.ships || 0}).`; if (left(W, me, 'landing')) return `Your landing craft are being readied: ${fmtT(left(W, me, 'landing'))}.`; return null; }
    return null; }
  const modeRoute = (W, u, h, mode) => mode === 'para' ? { rt: 'air', km: nearKm(W, u, h) } : mode === 'landing' ? { rt: 'sea', km: 0 } : null;
  // paratroopers who were not relieved in time pull out, and the province goes back to its owner
  function paraTick(W, u) { const n = W.A[u]; if (!n || !n.para) return false; let ch = false;
    for (const [hk, o] of Object.entries(n.para)) { const h = +hk; if (owner(W, h) !== u) { delete n.para[hk]; ch = true; continue; } if (W.now < o.until) continue;
      delete n.para[hk]; ch = true; const linked = land(h).some(k => owner(W, k) === u) || !!(n.outposts && n.outposts[h]), d = W.A[o.from];
      if (linked || !d || d.cap == null) { note(W, u, 'war', `🪂 Your paratroopers in ${pname(h)} linked up with your army. The province is yours for good.`); continue; }
      delete n.hexes[h]; xferDev(W, u, o.from, h, 0); if (n.conq) delete n.conq[h]; if (n.outposts && n.outposts[h]) { n.outposts = { ...n.outposts }; delete n.outposts[h]; } d.hexes[h] = W.now; W.OWN[h] = { u: o.from, ts: W.now };
      note(W, u, 'war', `🪂 Nobody reached your paratroopers in ${pname(h)} in time. They pulled out and ${d.name} took the province back.`); note(W, o.from, 'war', `🪂 ${n.name}'s paratroopers pulled out of ${pname(h)}. The province is yours again.`);
      news(W, u, `🪂 ${n.name}'s paratroopers withdrew from ${pname(h)}, which went back to ${d.name}.`); touch(W, o.from); }
    if (!Object.keys(n.para).length) delete n.para; return ch; }
  const navalOk = (W, u, rt) => { const me = W.A[u]; return rt === 'sea' ? (me.ships || 0) > 0 : rt === 'ocean' ? hasCoast(W, u) && (me.ships || 0) >= 5 : true; };
  const airborneOk = n => (n.tech || 0) >= AIRBORNE.tech && (n.air || 0) >= AIRBORNE.min;
  function reachBy(W, u, h) { const r = reach(W, u, h); if (!r || r.rt === 'land' || r.rt === 'march' || navalOk(W, u, r.rt) || !airborneOk(W.A[u])) return r; return { rt: 'air', km: r.km, via: r.rt, staged: r.staged }; }
  function route(W, u, h) { const r = reachBy(W, u, h); return r ? r.rt : null; }
  // strength and cost by route: borders fight at full strength; distant fronts lose up to 45% and cost more to supply
  const distF = km => Math.max(.55, 1 - km / 12000);
  const logiCut = n => { const g = n && bestGen(n, 'logistics'); return g ? 1 - g.stars * .1 : 1; };
  const routeMult = (r, n) => r.rt === 'air' ? AIRBORNE.str * distF(r.km) : r.rt === 'land' ? 1 : r.rt === 'sea' ? .8 : 1 - (1 - (r.rt === 'march' ? distF(r.km) : .8 * distF(r.km))) * logiCut(n);
  const routeCostX = (r, n) => r.rt === 'air' ? AIRBORNE.costX + r.km / 2500 * logiCut(n) : r.rt === 'land' || r.rt === 'sea' ? 1 : 1 + r.km / 2500 * logiCut(n);
  const PER_SHIP = { sea: 100, ocean: 75 };
  const fmtT = ms => { const s = Math.ceil(ms / 1e3); if (s >= 3600) return Math.floor(s / 3600) + 'h ' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + 'm'; return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  /* THE LAND LIMIT (Dec 9). Every nation has a most-provinces-it-may-hold: LANDCAP.base, or what it already held when the limit came in if that was more (n.lcap,
     legacy pieces included). A nation above the base can never grow, and its limit follows it down: land it loses or releases cannot be replaced, until it is at the base
     like everyone else. Nothing is ever taken away. At the limit a nation cannot settle, build an outpost on free land, take a province in battle or receive one in a trade
     or a peace deal. The Rising Power has no limit and can always be fought. Switch: config.landCap === false turns it off; config.landCapBase changes the base. */
  const LANDCAP = { base: 80 };
  const landCapOn = W => !(W.cfg && W.cfg.landCap === false), landCapBase = W => { const b = W.cfg && +W.cfg.landCapBase; return b >= 10 && b <= 5000 ? Math.floor(b) : LANDCAP.base; };
  const landCap = (W, u) => { const n = W.A[u]; if (!n || !landCapOn(W) || (n.ai && n.ai.boss)) return Infinity; const b = landCapBase(W); return Math.max(b, n.lcap != null ? n.lcap : hexesOf(W, u).length); };
  const landRoom = (W, u) => { const c_ = landCap(W, u); return c_ === Infinity ? Infinity : c_ - hexesOf(W, u).length; };
  const landCapWhy = (W, u, k) => { if (landRoom(W, u) >= (k || 1)) return ''; const c_ = landCap(W, u), b = landCapBase(W); return `Your nation is at its land limit of ${num(c_)} provinces${c_ > b ? ` (it can shrink but not grow until it is down to ${num(b)})` : ''}. Release a province first if you want this one.`; };
  function landCapTick(W, u) { const n = W.A[u]; if (!n || n.cap == null || !landCapOn(W) || (n.ai && n.ai.boss)) return false; const b = landCapBase(W), k = hexesOf(W, u).length; if (n.lcap == null) { n.lcap = Math.max(b, k); return true; } if (n.lcap > b && k < n.lcap) { n.lcap = Math.max(b, k); return true; } return false; }
  function canAttack(W, u, h, vas) {
    const me = W.A[u]; if (!me) return 'Found a nation first.'; if (!W.cfg.war) return 'Warfare is currently disabled by the administrators.';
    const v = owner(W, h); if (!v || v === u) return 'Not a foreign province.'; const n = W.A[v];
    /* Dec 10 (owner): a nation at its land limit may still attack; a province it wins becomes free land instead of joining it (see attack) */
    if ((n.wgz || 0) > W.now) return `${n.name} is away at war games and cannot be touched until they end.`;
    if (n.overlord === u || me.overlord === v) return n.overlord === u ? `${n.name} is your vassal. Release it first to fight it.` : `You are ${n.name}'s vassal. Declare independence first.`;
    if (rankOf(me.xp) < 2) return `You must reach the rank of Mayor (300 XP) to wage war. You have ${num(me.xp)} XP.`;
    if (!atWar(W, u, v)) return `You are not at war with ${n.name}. Declare war first.`;
    { const cf = ceasefireMsg(W, me, n); if (cf) return cf; }
    const mob = tq(W, W.m.mobilize * MIN); if (W.now - warSince(W, u, v) < mob) return `Forces are mobilizing — ready in ${fmtT(mob - (W.now - warSince(W, u, v)))}.`;
    const theyHitMe = hitRecently(W, u, v);
    // AI nations get none of the protections meant for real players
    if (!n.ai && n.vac > W.now) return `${n.name} is on vacation until ${new Date(n.vac).toUTCString().slice(5, 16)}.`;
    if (!n.ai && n.idle) return `${n.name}’s leader has been away for over a week, so its land is going back to unclaimed land. It cannot be attacked.`; // Dec 12 (owner): inactive land goes back to the wild, not to attackers
    if (!theyHitMe && !n.ai && !n.protOff && W.now - n.created < W.cfg.protectH * HOUR && !(n.out || []).some(e => e.type === 'battle')) return `${n.name} is under new-nation protection.`;
    if (shieldOn(W, n)) return `${n.name} is rebuilding under international protection for another ${fmtT(n.shield - W.now)}.`;
    const fairWar = (R(W, u, v).fair || 0) === 1;
    if (W.cfg.weakRule && !theyHitMe && !fairWar && !n.ai && score(W, v) < score(W, u) * .4) return `${n.name} is far weaker than you. Attacking them is not permitted.`;
    if (W.OWN[h].cap) {
      if (!W.cfg.conquest) return 'Capitals cannot be captured.';
      if (Object.keys(n.hexes || {}).length > 1) return `The capital can only be besieged once ${n.name} has lost all its other provinces.`;
      // the defender always gets a warning period: from losing its last other province, or from the declaration of war (none for AI)
      const start = n.ai ? 1 : n.lastStand || warSince(W, u, v);
      const nukeCap = n.nuke && !rogue(W, n), ls = start + (W.cfg.lastStandH ?? 24) * HOUR * (nukeCap ? 2 : 1); // a nuclear power holds out twice as long
      if (W.now < ls) return `${n.name} is making its last stand${nukeCap ? ' behind its nuclear deterrent' : ''}. The capital can be besieged in ${fmtT(ls - W.now)}.${nukeCap ? ' Beware: if it falls, its last nuclear missile fires at the conqueror.' : ''}`;
    }
    const r = reachBy(W, u, h); if (!r) return 'Found a nation first.';
    const orAir = ` Or fly troops in: an airborne invasion needs tech level ${AIRBORNE.tech} and at least ${num(AIRBORNE.min)} aircraft (each carries ${num(AIRBORNE.per)} troops).`;
    if (r.rt === 'sea' && !(me.ships > 0)) return 'This province is across the sea. Build warships to carry your troops.' + orAir;
    if (r.rt === 'ocean' && !hasCoast(W, u)) return 'This province is overseas. You need a coastal province and warships to reach it.' + orAir;
    if (r.rt === 'ocean' && (me.ships || 0) < 5) return `This province is overseas. You need at least 5 warships to carry an invasion (75 troops each). You have ${me.ships || 0}.` + orAir;
    if (left(W, me, 'attack')) return `Your forces are regrouping: ${fmtT(left(W, me, 'attack'))}.`;
    return null;
  }
  // everything a player needs to judge an attack, computed the same way the battle is
  function attackPlan(W, u, h, X, AIR, mode) {
    const me = W.A[u], v = owner(W, h), d = v && W.A[v]; if (!me || !d) return null;
    const modeW = mode === 'para' || mode === 'landing' ? modeWhy(W, u, h, mode) : null, r = (mode === 'para' || mode === 'landing' ? modeRoute(W, u, h, mode) : null) || reachBy(W, u, h); if (!r) return null;
    const SEA = r.rt === 'sea' || r.rt === 'ocean', AIRB = r.rt === 'air', perShip = PER_SHIP[r.rt] || 0;
    const maxX = Math.max(0, SEA ? Math.min(me.troops, (me.ships || 0) * perShip) : AIRB ? Math.min(me.troops, (me.air || 0) * AIRBORNE.per) : me.troops);
    X = X == null ? Math.floor(maxX * .8) : Math.max(0, Math.min(maxX, Math.floor(X))); AIR = AIR == null ? Math.floor((me.air || 0) * .8) : Math.max(0, Math.min(me.air || 0, Math.floor(AIR)));
    if (AIRB) { AIR = Math.max(AIR, Math.min(me.air || 0, Math.ceil(X / AIRBORNE.per))); X = Math.min(X, AIR * AIRBORNE.per); } // the aircraft carry the troops
    const mult = routeMult(r, me) * (mode === 'para' ? PARAX.str : mode === 'landing' ? LANDX.str : 1), cx = routeCostX(r, me), base = atkCost(W, X, me);
    const armWhy = armorWhy(r.rt, me), ARM = mode === 'armor' && !armWhy, AO = armorOf(me, X);
    const cost = { cash: Math.round(base.cash * cx), oil: Math.ceil(base.oil * cx * (ARM ? 1 + (ARMOR.oilX - 1) * AO.sh : 1)) + AIR * 2, food: Math.ceil(base.food * cx), steel: ARM ? Math.ceil(AO.cov * ARMOR.steel) : 0 };
    const sup = jointSupport(W, u, v), supStr = sup.reduce((t, x) => t + x.str, 0);
    const CO = coordF(W, u, v);
    const atk = (X * (ARM ? AO.atk : 1) + AIR * 20) * atkMult(me) * mult * (rogue(W, d) ? 1.15 : 1) * Math.sqrt(gapF(me, d)) * CO.f + supStr, def = defense(W, h, u);
    // chance: average over the battle's random spread (attack ±15%, defense ±10%), times the chance of winning at sea first
    const grid = (a, b, sa, sb) => { let w = 0; for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) if (a * (1 - sa + 2 * sa * (i + .5) / 20) > b * (1 - sb + 2 * sb * (j + .5) / 20)) w++; return w / 400; };
    let chance = def > 0 ? grid(atk, def, .15, .1) : 1;
    if (SEA && d.ships > 0) chance *= grid((me.ships || 0) * 25 * techF(me), navalDefense(W, h), .15, .1);
    if (AIRB && d.air > 0) chance *= 1 - Math.min(.5, d.air / (d.air + AIR * 1.5) * .25); // some transports may be shot down
    return { rt: r.rt, km: r.km, via: r.via, staged: r.staged, base: r.base, csg: r.csg, coord: CO.who.length ? { pct: Math.round((CO.f - 1) * 100), who: CO.who } : undefined, mult, costX: cx, X, AIR, maxX, perShip: AIRB ? AIRBORNE.per : perShip, cost, h: +h, v, defAllies: allies(W, v).filter(a => a !== u && !pact(W, a, u, 'ally')).map(a => ({ a, name: W.A[a].name, t: Math.round((W.A[a].troops || 0) * .1) })).filter(x => x.t > 0).sort((x, y) => y.t - x.t), defOwn: Math.round((d.troops || 0) * .5 + Math.min((d.air || 0) * 10, (d.troops || 0) * .5)), defCap: lentCapOn(W), atk: Math.round(atk), def: Math.round(def), chance, sup, supStr: Math.round(supStr), bat: batOf(W, d, h), wx: seasonInfo(W, h), mode: ARM ? 'armor' : mode === 'para' || mode === 'landing' ? mode : 'inf', modeW, paraWhy: modeWhy(W, u, h, 'para'), landWhy: modeWhy(W, u, h, 'landing'), armWhy, dev: devLvl(d, h), lossF: ARM ? AO.loss : 1, arm: AO, regroupMin: r.rt === 'ocean' || AIRB ? 60 : r.rt === 'march' ? 45 : 30 };
  }
  const terrainF = (h, rt) => (P[h].m ? 1.25 : 1) * (P[h].r && rt === 'land' ? 1.15 : 1);
  const oplOf = n => n && n.opl && !Array.isArray(n.opl) && typeof n.opl === 'object' ? n.opl : {}; // outpost levels (Dec 5: no longer shares a name with the operation locks)
  const opLvl = (n, h) => n && n.outposts && n.outposts[h] ? Math.min(OUTLV.max, Math.max(1, oplOf(n)[h] || 1)) : 0;
  const outpostDef = (W, n, h) => { const o = n && n.outposts; if (!o) return 1; if (o[h]) return OUTLV.def[opLvl(n, h)]; let b = 1; for (const k of land(h)) if (o[k] && owner(W, k) === owner(W, h)) b = Math.max(b, OUTLV.def[opLvl(n, k)]); return b; };
  // distance to the nearest base: the capital, or an outpost (whose reach grows with its level)
  // distance for governing a far-flung province (Dec 5): from the capital or the nearest outpost you still hold, whichever is closer
  function govKm(W, u, h) { const n = W.A[u]; if (!n || !P[n.cap] || !P[h]) return 0; let d = kmBetween(+h, +n.cap); for (const k of Object.keys(n.outposts || {})) if (+k !== +h && owner(W, +k) === u && P[+k]) d = Math.min(d, kmBetween(+h, +k)); return d; }
  function supplyKm(W, u, h) { const n = W.A[u]; if (!n || !P[n.cap] || !P[h]) return 0; let d = kmBetween(+h, +n.cap); for (const k of Object.keys(n.outposts || {})) if (owner(W, +k) === u) d = Math.min(d, Math.max(0, kmBetween(+h, +k) - OUTLV.km[opLvl(n, k)])); return d; }
  const supplyOn = W => !!(W.cfg && W.cfg.supply !== false);
  const CRUISE = { cutH: 6, unrestH: 3 }; // Dec 3: a cruise missile that lands also wrecks roads and depots: that province drops one supply step for 6 hours, and if it was already far from the capital, separatists stir there for 3 hours
  function supplyF(W, u, h) { const n = W.A[u]; if (!supplyOn(W) || !n || (n.ai && n.ai.boss) || +h === +n.cap || (W.OWN[h] && W.OWN[h].cap)) return 1; const d = supplyKm(W, u, h), cut = n.cut && n.cut[h] > W.now; return d <= SUPPLY.full ? (cut ? SUPPLY.midF : 1) : d <= SUPPLY.mid && !cut ? SUPPLY.midF : SUPPLY.farF; }
  // a big empire's army is spread thin: every province past 10 weakens the defence of each non-capital province a little (30 provinces 72%, 60 58%, 100 50%)
  const spreadF = (W, v) => { const k = hexesOf(W, v).length; return k > 10 ? Math.pow(10 / k, .3) : 1; };
  // LATE-GAME PURCHASES (they buy power and standing, never income; prices are set in hours of the buyer's own tax income so they stay expensive as nations grow).
  // The buying itself happens on the server (/api/late); the core only applies the effects: hired mercenaries, the alliance headquarters level, and space race stages.
  const MERC = { h: 24, f: .25, hours: 4, floor: 1e8 };
  const HQ = { levels: 5, hours: [12, 36, 84, 180, 360], floor: [2e9, 6e9, 1.4e10, 3e10, 6e10], joint: .10, def: .02, min: 1e8 }; // each level costs that many hours of the members' combined tax income (total paid in), so a small alliance pays small-alliance prices
  const POPSLOW = { drop: .03, h: 24, f: .5 };
  const SPACE = { cdH: 12, firstX: 2, tax: .015, stages: [{ n: 'Weather satellite network', ic: '🛰', floor: 1e10, h: 8, pr: 5 }, { n: 'Orbital shipyard', ic: '🚀', floor: 2.5e10, h: 12, pr: 8 }, { n: 'Lunar outpost', ic: '🌕', floor: 6e10, h: 18, pr: 12 }, { n: 'Asteroid mining station', ic: '☄', floor: 1.5e11, h: 24, pr: 16 }, { n: 'Interstellar probe', ic: '🌌', floor: 4e11, h: 36, pr: 25 }] }; // price: the floor, or that many hours of the buyer's tax income if that is more
  const mercOn = (n, k, now) => !!(n && n.merc && n.merc.k === k && n.merc.until > (now || Date.now()));
  const hqLv = (W, u) => { const b = blocOf(W, u); return b && b.hq ? Math.max(0, Math.min(HQ.levels, b.hq.lv || 0)) : 0; };
  // SOFTENING: a strong attack that lands leaves its province battered: each hit takes 15% off that province's defense for 6 hours, up to 60%. While a nation has a battered
  // province, follow-up strikes concentrate on the same breach instead of landing at random. (Admin switch: soften.)
  const BATTER = { per: .15, max: 4, h: 6, kinds: ['bunker', 'ballistic', 'bombard', 'artillery', 'cruise', 'carpet', 'drones', 'hypersonic', 'orbital', 'stealth', 'carrier', 'subsalvo'] };
  const batOf = (W, n, h) => { const b = n && n.bat && n.bat[h]; return b && b.t > W.now && W.cfg.soften !== false ? b.k : 0; };
  const batF = (W, n, h) => 1 - BATTER.per * batOf(W, n, h);
  function batter(W, v, h, k) { const d = W.A[v]; if (W.cfg.soften === false || !d || owner(W, h) !== v) return 0; const cur = batOf(W, d, h), b = {}; for (const [x, o] of Object.entries(d.bat || {})) if (o && o.t > W.now) b[x] = o;
    b[h] = { k: Math.min(BATTER.max, cur + (k || 1)), t: W.now + tq(W, BATTER.h * HOUR) }; d.bat = b; return b[h].k; }
  const batPick = (W, v, hs) => { const d = W.A[v]; if (W.cfg.soften === false || !d || !d.bat) return null; let best = null; for (const h of hs) { const k = batOf(W, d, h); if (k > 0 && (!best || k > best.k)) best = { h, k }; } return best ? best.h : null; };
  // JOINT ATTACKS: an ally at war with the same enemy can put part of its army under standing orders to join allied assaults. Their strength is added to yours, they share the losses,
  // and each ally can join one assault every 15 minutes. (Admin switch: joint.)
  const JOINT = { shares: [0, .25, .5, 1], cdMin: 15 };
  const friendOf = (W, u, a) => pact(W, u, a, 'ally') || !!(blocOf(W, u) && blocOf(W, u) === blocOf(W, a));
  function jointSupport(W, u, v) { if (W.cfg.joint === false) return []; const out = [], mob = tq(W, W.m.mobilize * MIN);
    for (const a of Object.keys(W.A)) { const n = W.A[a]; if (a === u || a === v || !n || !(n.joint > 0) || !friendOf(W, u, a) || !atWar(W, a, v) || W.now - warSince(W, a, v) < mob || shieldOn(W, n)) continue; /* a nation under protection cannot fight from behind its shield */ if (Math.max((n.cd && n.cd.joint) || 0, n.jcd || 0) > W.now) continue;
      const sh = Math.min(1, n.joint), X = Math.floor((n.troops || 0) * sh), air = Math.floor((n.air || 0) * sh); if (X < 10) continue; const hq = blocOf(W, u) && blocOf(W, u) === blocOf(W, a) ? 1 + HQ.joint * hqLv(W, a) : 1; out.push({ a, name: n.name, X, air, str: Math.round((X + air * 20) * atkMult(n) * hq), ...(hq > 1 ? { hq: Math.round((hq - 1) * 100) } : {}) }); }
    return out; }
  function jointSet(W, u, share) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const sh = Number(share); if (!JOINT.shares.includes(sh)) fail('Choose 0, 25, 50 or 100 percent.'); n.joint = sh; n.jointAt = W.now; /* Dec 7: the player has made a choice, so the reminder goes away */ touch(W, u); return { msg: sh ? `Standing order set: ${Math.round(sh * 100)}% of your army joins allied assaults on nations you are at war with.` : 'Standing order cancelled: your army no longer joins allied assaults.' }; }
  // Allied-defense cap: the troops allies lend to a province can never be more than the owner's own defending force. Starts when the real world returns, so the season's wars finish under the rules they began with.
  const lentCapOn = W => !(W.cfg && (W.cfg.fresh || W.cfg.chaos || W.cfg.lentCap === false));
  function defense(W, h, attacker) {
    const v = owner(W, h), n = W.A[v], tp = (n.troops || 0) * .5; let t = tp + Math.min((n.air || 0) * 10, tp); /* the air force supports the army: it can add at most as much again as the troops, so a nation can't hold every province with planes alone */ { let lent = 0; for (const a of allies(W, v)) if (a !== attacker && !(attacker && pact(W, a, attacker, 'ally'))) lent += (W.A[a].troops || 0) * .1; /* Dec 4: an ally of both sides does not defend one against the other */ t += lentCapOn(W) ? Math.min(lent, t) : lent; /* Dec 5: allies can at most double a nation's own defense (from the end of Season 2) */ }
    const rt = attacker ? route(W, attacker, h) : 'land';
    return t * (1 + UPG.min.list.defense.f * minL(n, 'defense')) * techF(n) * (1 + soft(n.fort, 8) * .1) * (1 + rankOf(n.xp) * .08) * holdF(W, n, h) * (specOn(W) && specLvl(n, h) && specOf(h).def ? 1 + specOf(h).def * specLvl(n, h) : 1) * oilF(n) * GOV[n.gov].mil * moraleF(n) * terrainF(h, rt) * ((n.regroup || 0) > W.now ? .75 : 1) * (W.OWN[h] && W.OWN[h].cap ? ((n.capMoved || 0) + CAPMOVE.fortH * HOUR > W.now ? 1.15 : 1.5) * (n.nuke && !rogue(W, n) ? 2 : 1) : spreadF(W, v)) * genF(n, 'defense') * puF(n, 'def') * fxMul(n, 'def') * outpostDef(W, n, h) * supplyF(W, v, h) * realDefF(W, v, h) * batF(W, n, h) * (mercOn(n, 'def', W.now) ? 1 + MERC.f : 1) * (1 + HQ.def * hqLv(W, v)) * (measure(W, n, 'guarantee') ? 1.2 : 1) * ((n.ai && n.ai.boss && n.ai.defX) || 1);
  }
  const navalDefense = (W, h) => { const v = owner(W, h), n = W.A[v]; return (n.ships || 0) * 25 * techF(n) * 1.2; };
  const bestGen = (n, type) => (n.gens || []).filter(g => g.type === type).reduce((b, g) => !b || g.stars > b.stars ? g : b, null);
  const genF = (n, type) => { const g = bestGen(n, type); return g ? 1 + g.stars * .04 : 1; };
  const puF = (n, k) => { let f = 1; for (const [u_, c] of Object.entries((n && n.pu) || {})) if (PUNITS[u_]) f += (PUNITS[u_][k] || 0) * Math.min(c, PUNITS[u_].max); return f; };
  const atkMult = n => (mercOn(n, 'atk') ? 1 + MERC.f : 1) * (1 + UPG.min.list.defense.f * minL(n, 'defense')) * puF(n, 'atk') * techF(n) * oilF(n) * GOV[n.gov].mil * moraleF(n) * genF(n, 'attack') * ((n.ai && n.ai.boss && n.ai.atkX) || 1); // atkX/defX: the admins' Rising Power difficulty
  function newGeneral(W, u, rng) {
    const n = W.A[u]; n.gens = n.gens || []; if (n.gens.length >= 3) return null;
    const r = rng(), type = r < .4 ? 'attack' : r < .7 ? 'defense' : 'logistics';
    const g = { id: rid(), name: GEN_FIRST[Math.floor(rng() * GEN_FIRST.length)] + ' ' + GEN_LAST[Math.floor(rng() * GEN_LAST.length)], type, stars: 1, wins: 0, t: W.now };
    n.gens.push(g); return g;
  }
  const atkCost = (W, x, n) => { const c0 = Math.round(x * 25 * W.m.atkCost); return { cash: n && (n.troops || 0) > 0 ? gp(W, n, c0, GDPPX.attack * Math.min(1, x / Math.max(1, n.troops))) : c0, oil: Math.ceil(x / 10), food: Math.ceil(x / 20) }; }; // with the switch on, sending your whole army costs at least 0.4% of GDP, and part of it that share

  // ---------- decisions: situational conditions ----------
  const COND = {
    war: (W, u) => wars(W, u).length > 0, peace: (W, u) => !wars(W, u).length,
    dem: (W, u, n) => n.gov === 'dem', dic: (W, u, n) => n.gov === 'dic', mon: (W, u, n) => n.gov === 'mon', com: (W, u, n) => n.gov === 'com', notdem: (W, u, n) => n.gov !== 'dem',
    lowAp: (W, u, n) => n.approval < 40, highAp: (W, u, n) => n.approval > 70, lowSt: (W, u, n) => n.stability < 40, highTax: (W, u, n) => n.tax > 30, lowTax: (W, u, n) => n.tax < 15,
    rich: (W, u, n) => n.cash > 5e6, poor: (W, u, n) => n.cash < 3e5 || debtRatio(n) > 1, big: (W, u) => hexesOf(W, u).length >= 6, small: (W, u) => hexesOf(W, u).length <= 3,
    army: (W, u, n) => n.troops > 1500, sanctioned: (W, u, n) => sanctioned(n), allied: (W, u) => allies(W, u).length > 0, trader: (W, u) => traders(W, u).length > 0,
    lowFood: (W, u, n) => n.res.food < 150, oilRich: (W, u, n) => n.res.oil > 600, tech: (W, u, n) => n.tech >= 5, rank3: (W, u, n) => rankOf(n.xp) >= 3,
    neighbors: (W, u) => hexesOf(W, u).some(h => nbrs(h).some(k => owner(W, k) && owner(W, k) !== u))
  };
  const condOk = (W, u, c) => !c || c.split(' ').every(k => COND[k] ? COND[k](W, u, W.A[u]) : true);

  // ---------- mutation helpers (server only) ----------
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function log(n, t, W) { n.log = [{ t: W ? W.now : Date.now(), x: t }, ...(n.log || [])].slice(0, 150); } // routine lines (taxes, recruits, production) used to push a strike result out of a 60-line log within minutes
  function pushOut(W, u, e) { const n = W.A[u]; e.id = rid(); e.t = W.now; n.out = [e, ...(n.out || [])].slice(0, 80); }
  function news(W, u, t) { pushOut(W, u, { type: 'news', x: t }); log(W.A[u], t, W); W.news.push(t); }
  const note = (W, u, kind, text) => { if (W.A[u]) W.notes.push({ u, kind, text }); };
  // how much aggression an attack adds, by target: real players x4/3, AI nations x1/3, the Rising Power 0
  // fighting AI nations alone never gets you sanctioned: hits on an AI nation can't push aggression past 34 (the Council's first threshold is 35)
  // ---------- NATION DEVELOPMENT: ministries, infrastructure, storage, processing, civil defence, counter-intelligence, reserves, trade routes ----------
  // Every bonus is small and capped, and every price is the higher of a floor and a multiple of the nation's own tax income, so it stays a real choice for small and large nations alike.
  const UPG = {
    min: { max: 10, floor: 5e6, grow: 3.9, list: { /* level 1 is cheap enough for a new nation; the top level costs about what it always did */
      treasury: { n: 'Treasury', ic: '🏦', f: .01, d: 'tax revenue' }, defense: { n: 'Defense', ic: '🛡', f: .01, d: 'attack and defence strength' }, interior: { n: 'Interior', ic: '🏛', f: .03, d: 'lower chance that far provinces break away' },
      foreign: { n: 'Foreign Affairs', ic: '🤝', f: .03, d: 'less aggression from your attacks', route: .05 }, science: { n: 'Science', ic: '🔬', f: .015, d: 'cheaper research' } } },
    lvl: { max: 5, floor: 2e7, grow: 13.3, list: {
      store: { n: 'Warehouses and strategic reserve', ic: '📦', depot: .3, protect: .08, imp: .05 }, refine: { n: 'Refineries and processing', ic: '⚗', oil: 150, yield: .7, food: 2000, pop: .0002, share: .02 },
      civil: { n: 'Civil defence', ic: '🚨', f: .06 }, ci: { n: 'Counter-intelligence bureau', ic: '🕵', succ: .03, caught: .2 } } },
    infra: { ladder: [25e9, 1e11, 4e11, 16e11], lvW: [.008, .042, .15, .3, .5], list: {
      grid: { n: 'National power grid', ic: '⚡', h: 4, steel: 3000, goods: 1500, f: .06, d: 'Production of every resource +6%.' }, rail: { n: 'Rail network', ic: '🚆', h: 6, steel: 5000, goods: 1000, f: .08, d: 'Army upkeep −8%.' },
      uni: { n: 'Universities', ic: '🎓', h: 8, steel: 1000, goods: 4000, f: .08, d: 'Research costs 8% less.' }, ports: { n: 'Deep-water ports', ic: '⚓', h: 6, steel: 4000, goods: 2000, f: .25, imp: .2, coast: true, d: 'Trade routes pay 25% more and your daily import limit is 20% higher. Needs a coast.' } } },
    route: { max: 40, pay: 1, cap: 4, floor: 1e7, inc: 120 }, // Dec 6: routes are unlimited (40 is only a safety limit); only your best `cap` pay each hour
    reserve: { capF: .5, cash: 100, upkeep: 1.5, cdMin: 10, callMin: 30 } };
  const upOf = n => (n && n.up) || {}, minL = (n, k) => clamp((upOf(n).min || {})[k] || 0, 0, UPG.min.max), lvlL = (n, k) => clamp((upOf(n).lvl || {})[k] || 0, 0, UPG.lvl.max);
  // INFRASTRUCTURE PROGRAMS have 5 levels; each level gives a fifth of the program's full effect and costs a fifth of its full price, steel, goods and building time.
  // A program built before levels existed was paid for in full, so it counts as level 5.
  const INFRA_LV = 5, infraLv = (n, k) => { const U = upOf(n); if (!(U.infra || {})[k]) return 0; const l = (U.il || {})[k]; return l == null ? INFRA_LV : clamp(l, 1, INFRA_LV); }, infraF = (n, k) => infraLv(n, k) / INFRA_LV, hasInfra = (n, k) => infraLv(n, k) > 0;
  const infraDesc = (k, lv) => { const p = f => Math.round(f * 100 * lv / INFRA_LV * 10) / 10, L = UPG.infra.list; return k === 'grid' ? `Production of every resource +${p(L.grid.f)}%.` : k === 'rail' ? `Army upkeep −${p(L.rail.f)}%.` : k === 'uni' ? `Research costs ${p(L.uni.f)}% less.` : k === 'ports' ? `Trade routes pay ${p(L.ports.f)}% more and your daily import limit is ${p(L.ports.imp)}% higher.` : ''; };
  // which price step a program is on: the 1st, 2nd, 3rd and 4th program a nation starts each cost more, and a program keeps its step for all five levels
  const progSlot = (n, k) => { const U = upOf(n), io = U.io || {}; if (io[k] != null) return io[k]; const started = Object.keys(U.infra || {}); if (started.includes(k)) return started.slice().sort((a, b) => (U.infra[a] || 0) - (U.infra[b] || 0)).indexOf(k); return new Set([...started, ...Object.keys(io), ...(U.build ? [U.build.k] : [])]).size; };
  // Development prices are the same for every nation and climb steeply by level. They do not depend on income, so a small nation gets no discount on levels it keeps for good.
  const upCost = (W, u, grp, k) => { const n = W.A[u], G = UPG[grp], l = grp === 'min' ? minL(n, k) : lvlL(n, k); return Math.round(G.floor * Math.pow(G.grow, l)); };
  const progCost = (W, u, k) => { const n = W.A[u], L = UPG.infra.ladder, w = UPG.infra.lvW, lv = Math.min(INFRA_LV - 1, infraLv(n, k || '?')); return Math.round(L[Math.min(progSlot(n, k || '?'), L.length - 1)] * w[lv]); }; // a program's first level is cheap and each one after costs more; the five together cost the same as before // the price of ONE level; your 1st, 2nd, 3rd and 4th program each cost more
  const progNeed = k => { const I_ = UPG.infra.list[k]; return { steel: Math.ceil(I_.steel / INFRA_LV), goods: Math.ceil(I_.goods / INFRA_LV), h: I_.h / INFRA_LV }; };
  const cdF = d => 1 - UPG.lvl.list.civil.f * lvlL(d, 'civil'); // civil defence: how much of the usual damage from bombs, missiles and nukes still lands
  const storeKeep = d => 1 - UPG.lvl.list.store.protect * lvlL(d, 'store'); // strategic reserve: the share of a stockpile that bombing, sabotage and raids can still reach
  const reserveCap = n => Math.floor(troopCap(n) * UPG.reserve.capF);
  // STORAGE CAPS: food, oil and steel only fit in your warehouses. Each holds 48 hours of whichever is bigger, what you make or what you use, plus 24 hours per warehouse level (a week at level 5), and never less than a floor that grows with your land.
  // Production that does not fit is sold on the world market at a forced-sale discount. Stock already above the cap is not taken: 2% of the extra is sold each hour until it fits.
  // FOOD SPOILS: food beyond two days of what your people eat loses 0.5% of the extra each hour; every warehouse level slows that by 10%.
  const STORE = { res: ['food', 'oil', 'steel', 'goods'], baseH: 48, perLvH: 24, floor: 50000, perProv: 5000, sellF: .6, drainH: .02, /* deep storage: three more warehouse levels above the fifth. Very expensive, and each one costs upkeep every hour for as long as it is open */ deepH: 36, deep: [{ cost: 1e12, up: 3e8 }, { cost: 2.5e12, up: 7.5e8 }, { cost: 6e12, up: 1.8e9 }], spoil: { safeH: 48, floor: 20000, pctH: .005, lvlCut: .1 } };
  const storeDeep = n => clamp(Math.floor((upOf(n).deep) || 0), 0, STORE.deep.length);
  const storeHours = n => STORE.baseH + STORE.perLvH * lvlL(n, 'store') + STORE.deepH * storeDeep(n);
  const storeUpkeep = n => { let t = 0; for (let i = 0; i < storeDeep(n); i++) t += STORE.deep[i].up; return t; }; // an hour
  function storeDeepCmd(W, u, down) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const d = storeDeep(n); n.up = n.up || {};
    if (down) { if (!d) fail('You have no deep storage to close.'); n.up.deep = d - 1; log(n, `Deep storage level ${d} closed. Its upkeep has stopped.`, W); touch(W, u); return { msg: `Deep storage level ${d} closed. Anything over your new limits will be sold off as usual.` }; }
    if (lvlL(n, 'store') < UPG.lvl.max) fail(`Deep storage opens once your warehouses reach level ${UPG.lvl.max}.`); if (d >= STORE.deep.length) fail('Deep storage is already at its top level.'); const L = STORE.deep[d]; if ((n.cash || 0) < L.cost) fail(`Deep storage level ${d + 1} costs ${money(L.cost)}.`);
    n.cash -= L.cost; n.up.deep = d + 1; gainXP(W, u, 25); log(n, `Deep storage level ${d + 1} built (${money(L.cost)}). Upkeep: ${money(storeUpkeep(n))} an hour in all.`, W); touch(W, u); return { msg: `Deep storage level ${d + 1} is open: ${STORE.deepH} more hours of storage.` }; }
  function storeCaps(W, u, p, c) { const n = W.A[u]; if (!n) return {}; p = p || production(W, u); c = c || consumption(n); const H = storeHours(n), fl = STORE.floor + STORE.perProv * hexesOf(W, u).length, o = {};
    for (const r of STORE.res) o[r] = Math.max(fl, Math.round(6 * H * Math.max(p[r] || 0, c[r] || 0))); return o; }
  const storeRoom = (W, u, r) => { if (!STORE.res.includes(r)) return Infinity; const n = W.A[u]; return Math.max(0, storeCaps(W, u)[r] - Math.floor((n.res || {})[r] || 0)); };
  const spoilSafe = (n, c) => Math.max(STORE.spoil.floor, Math.round((c || consumption(n)).food * 6 * STORE.spoil.safeH));
  const spoilRate = n => STORE.spoil.pctH * (1 - STORE.spoil.lvlCut * lvlL(n, 'store')); // share of the extra food lost per hour
  const storeOn = W => W.cfg.storeCaps !== false;
  // one 10-minute step: spoil food, then sell whatever no longer fits. pre = the stock before this step's production was added
  function storeStep(W, u, p, c, pre) { const n = W.A[u]; if (!n || (n.ai && n.ai.boss) || !storeOn(W)) return; const day = Math.floor(W.now / 864e5); if (!n.ovf || n.ovf.d !== day) n.ovf = { d: day, q: {}, got: 0, spoil: 0 };
    const safe = spoilSafe(n, c); if (n.res.food > safe) { const lost = Math.floor((n.res.food - safe) * spoilRate(n) / 6); if (lost > 0) { n.res.food -= lost; n.ovf.spoil += lost; } }
    const cap = storeCaps(W, u, p, c), s = spreads(W, u);
    for (const r of STORE.res) { const have = n.res[r] || 0; if (have <= cap[r]) continue;
      const fresh = Math.max(0, have - Math.max(pre[r] || 0, cap[r])), old = Math.max(0, Math.min(have, pre[r] || 0) - cap[r]), drain = Math.ceil(old * STORE.drainH / 6);
      let q = fresh + drain; if (mkOn(W)) { const room = Math.floor(mkRoomSell(W, r)); if (q > room) { const waste = Math.max(0, fresh - room); n.res[r] -= waste; n.ovf.w = (n.ovf.w || 0) + waste; q = Math.min(room, q); } }
      if (q <= 0) continue; const got = Math.round(RES[r].p * (W.m.price[r] || 1) * s.sell * STORE.sellF * q);
      n.res[r] -= q; n.cash += got; n.exp = (n.exp || 0) + got; n.ovf.q[r] = (n.ovf.q[r] || 0) + q; n.ovf.got += got; if (mkOn(W)) { W.MK.stock[r] = mkStock(W, r) + q; W.mkch = W.mkch || 1; } }
    finSync(W, n, 'ovf'); }
  function upgrade(W, u, grp, k) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (grp !== 'min' && grp !== 'lvl') fail('Unknown upgrade.'); const G = UPG[grp]; if (!has(G.list, k)) fail('Unknown upgrade.');
    const l = grp === 'min' ? minL(n, k) : lvlL(n, k); if (l >= G.max) fail(`${G.list[k].n} is already at its top level.`); const c = upCost(W, u, grp, k); if ((n.cash || 0) < c) fail(`Level ${l + 1} costs ${money(c)}.`);
    n.cash -= c; n.up = n.up || {}; n.up[grp] = { ...(n.up[grp] || {}), [k]: l + 1 }; gainXP(W, u, 10); log(n, `${G.list[k].n} raised to level ${l + 1} (${money(c)}).`, W); touch(W, u); return { msg: `${G.list[k].n} is now level ${l + 1}.` }; }
  function infraStart(W, u, k) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!has(UPG.infra.list, k)) fail('Unknown program.'); const I_ = UPG.infra.list[k], lv = infraLv(n, k); if (lv >= INFRA_LV) fail(`${I_.n} is fully built.`);
    if (upOf(n).build) fail('Another infrastructure program is under way. Wait for it to finish.'); if (I_.coast && !hasCoast(W, u)) fail(`${I_.n} needs a coastal province.`);
    const c = progCost(W, u, k), N_ = progNeed(k); if ((n.cash || 0) < c || (n.res.steel || 0) < N_.steel || (n.res.goods || 0) < N_.goods) fail(`Level ${lv + 1} of the ${I_.n} costs ${money(c)}, ${num(N_.steel)} steel and ${num(N_.goods)} goods.`);
    const slot = progSlot(n, k); n.cash -= c; n.res.steel -= N_.steel; n.res.goods -= N_.goods; n.up = n.up || {}; n.up.io = { ...(n.up.io || {}), [k]: slot }; n.up.build = { k, lv: lv + 1, ready: W.now + tq(W, N_.h * HOUR) }; log(n, `Work has begun on level ${lv + 1} of the ${I_.n} (${money(c)}).`, W); touch(W, u);
    const hm = N_.h >= 1 ? `${Math.round(N_.h * 10) / 10} hours` : `${Math.round(N_.h * 60)} minutes`; return { msg: `Work on level ${lv + 1} of the ${I_.n} has begun. It will be finished in ${hm}.` }; }
  // TRADE ROUTES: a standing route with an ally. Each side is paid every hour from its own tick while the two are allied, at peace and neither is blockaded.
  const routeOk = (W, u, v) => !!(W.A[u] && W.A[v] && u !== v && !atWar(W, u, v) && (pact(W, u, v, 'ally') || (blocOf(W, u) && blocOf(W, u) === blocOf(W, v))));
  const routesOf = (W, u) => { const mine = upOf(W.A[u]).routes || [], out = new Set(mine); for (const v of Object.keys(W.A)) if (v !== u && (upOf(W.A[v]).routes || []).includes(u)) out.add(v); return [...out].filter(v => W.A[v]); };
  const routePay = (W, u, v) => { const n = W.A[u]; return Math.round(Math.min(taxIncome(W, u), taxIncome(W, v)) * UPG.route.pay * (W.cfg.routePay == null ? 1 : Math.max(0, +W.cfg.routePay || 0)) /* the admins' brake on trade route income */ * (1 + UPG.min.list.foreign.route * minL(n, 'foreign')) * (1 + UPG.infra.list.ports.f * infraF(n, 'ports'))); };
  // Dec 6: the routes that pay this hour: the best-paying ones that aren't cut, up to the cap (abilities can add with 'rcap'); the rest wait on standby
  const routeCapN = n => UPG.route.cap + (fxAdd(n, 'rcap') || 0);
  function routeTop(W, u) { const n = W.A[u]; if (!n) return []; return routesOf(W, u).filter(v => !routeCut(W, u, v)).map(v => [v, routePay(W, u, v)]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, routeCapN(n)).map(x => x[0]); }
  const routeCut = (W, u, v) => !routeOk(W, u, v) ? 'not allied' : cyberOn(W, W.A[u], 'routes') || cyberOn(W, W.A[v], 'routes') ? 'cyber' : (W.A[u].blockade || 0) > W.now || (W.A[v].blockade || 0) > W.now ? 'blockade' : '';
  // the setup price is about 5 days (route.inc hours) of what THIS route will pay you, so every route pays for itself in the same time, whoever the partner is
  // in a 7-day fresh-start season both are a fifth: about one day of the route's pay, and a $2M floor
  const seasF = () => SEAS.on ? .2 : 1;
  const routeCost = (W, u, v) => { const p = v && W.A[v] ? routePay(W, u, v) : taxIncome(W, u); return Math.round(Math.max(UPG.route.floor * seasF(), (isFinite(p) ? p : 0) * UPG.route.inc * seasF()) / 1e5) * 1e5; };
  // Dec 4: a trade route must be accepted by both sides. Opening one sends an offer; the route opens, and its price is paid, only when the other side accepts. Offers lapse after 48 hours.
  const ROFF_H = 48;
  const rOffOpen = (W, a, b) => { const o = W.A[a] && W.A[a].rOff; return !!(o && o[b] && W.now - o[b] < ROFF_H * HOUR); };
  function routeOpen(W, u, v) { const n = W.A[u], cur = upOf(n).routes || [], c = routeCost(W, u, v); n.cash -= c; n.up = { ...(n.up || {}), routes: [...cur, v] }; if (n.rOff) delete n.rOff[v]; if (W.A[v].rOff) delete W.A[v].rOff[u];
    log(n, `Trade route opened with ${W.A[v].name} (${money(c)}).`, W); log(W.A[v], `Trade route opened with ${n.name}. It pays you both every hour.`, W); return c; }
  function routeSet(W, u, v, off, mode) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!has(W.A, v) || v === u) fail('Choose another nation.'); const cur = upOf(n).routes || [], them = W.A[v];
    if (off) { if (!cur.includes(v)) fail('You have no trade route with that nation.'); n.up = { ...(n.up || {}), routes: cur.filter(x => x !== v) }; touch(W, u); return { msg: `Trade route with ${them.name} closed.` }; }
    if (mode === 'withdraw') { if (!rOffOpen(W, u, v)) fail(`You have no open trade route offer to ${them.name}.`); delete n.rOff[v]; note(W, v, 'diplo', `${n.name} withdrew its trade route offer.`); touch(W, u, v); return { msg: `Trade route offer to ${them.name} withdrawn.` }; }
    if (mode === 'decline') { if (!rOffOpen(W, v, u)) fail(`${them.name} has no open trade route offer to you.`); delete them.rOff[u]; note(W, v, 'diplo', `${n.name} declined your trade route.`); touch(W, u, v); return { msg: `You declined ${them.name}'s trade route.` }; }
    // accepting: the nation that offered pays the setup price now and owns the route
    if (mode === 'accept' || (rOffOpen(W, v, u) && !cur.includes(v))) { if (!rOffOpen(W, v, u)) fail(`${them.name} has no open trade route offer to you.`);
      const tc = upOf(them).routes || []; if (tc.includes(u) || cur.includes(v)) { delete them.rOff[u]; fail('You already have a trade route with that nation.'); }
      if (!routeOk(W, v, u)) fail('Trade routes are only for allies: an alliance pact or the same alliance, and not at war.'); if (tc.length >= UPG.route.max) fail(`${them.name} already has ${UPG.route.max} trade routes, the most anyone can own.`);
      const c = routeCost(W, v, u); if ((them.cash || 0) < c) fail(`${them.name} can no longer pay the ${money(c)} to set up this route.`);
      routeOpen(W, v, u); note(W, v, 'diplo', `🚢 ${n.name} accepted your trade route. It is open and pays you both every hour (${money(c)} paid).`); touch(W, u, v); return { msg: `Trade route with ${them.name} is open. It pays you both every hour.` }; }
    if (cur.includes(v)) fail('You already have a trade route with that nation.'); if ((upOf(them).routes || []).includes(u)) fail(`${them.name} already opened a trade route with you, and it pays you both every hour. A second one would add nothing.`);
    if (rOffOpen(W, u, v)) fail(`You already offered a trade route to ${them.name}. Waiting for their answer.`);
    const pend = Object.keys(n.rOff || {}).filter(x => rOffOpen(W, u, x)).length; if (cur.length + pend >= UPG.route.max) fail(`You already have ${UPG.route.max} trade routes and offers, the most anyone can hold. Only your best ${routeCapN(n)} pay, so close a weak one first.`); if (!routeOk(W, u, v)) fail('Trade routes are only for allies: an alliance pact or the same alliance, and not at war.');
    const c = routeCost(W, u, v); if ((n.cash || 0) < c) fail(`Setting up this trade route costs ${money(c)}.`);
    n.rOff = n.rOff || {}; n.rOff[v] = W.now; log(n, `Trade route offered to ${them.name}.`, W); note(W, v, 'diplo', `🚢 ${n.name} offers you a trade route. It would pay you both every hour, and ${n.name} pays the setup. Accept it on the Development page.`);
    touch(W, u, v); return { msg: `Trade route offered to ${them.name}. It opens, and you pay ${money(c)}, when they accept.` }; }
  function refineSet(W, u, k, on) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (k !== 'oil' && k !== 'food') fail('Unknown process.'); if (!lvlL(n, 'refine')) fail('Build a refinery first.'); n.up = { ...(n.up || {}), ref: { ...((n.up || {}).ref || {}), [k]: !!on } }; touch(W, u); return { msg: on ? 'Processing switched on.' : 'Processing switched off.' }; }
  // RESERVES: part-time troops. Cheap to train and to keep; calling them up moves them into the army at once (only when at war or attacked in the last day).
  // STAND DOWN AND DISBAND: units taken out of service burn no oil or steel and cost no upkeep, but they do not fight or defend. Bringing them back takes 30 minutes.
  // Disbanding is for good: warships, aircraft and tanks return a quarter of the steel they were built with.
  const STANDBY = { k: { troops: { n: 'troops', scrap: 0 }, ships: { n: 'warships', scrap: 30 }, air: { n: 'aircraft', scrap: 10 }, tanks: { n: 'tanks', scrap: 20 } }, backMin: 30, scrapF: .25 };
  const sdOf = n => (n && n.sd) || {}, sdTroops = n => (sdOf(n).troops || 0) + Object.values((n && n.sdBack) || {}).reduce((t, b) => t + (b.k === 'troops' ? b.q : 0), 0);
  function standby(W, u, op, k, q) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const K = STANDBY.k[k]; if (!K) fail('Unknown unit.'); q = Math.floor(Number(q)); if (!(q > 0)) fail('Enter how many.');
    n.sd = n.sd || {};
    if (op === 'down') { const have = n[k] || 0; if (q > have) fail(`You only have ${num(have)} ${K.n} in service.`); if (k === 'troops' && have - q < 10 && wars(W, u).length) fail('Keep at least 10 troops in service while at war.');
      n[k] = have - q; n.sd[k] = (n.sd[k] || 0) + q; log(n, `${num(q)} ${K.n} stood down.`, W); touch(W, u); return { msg: `${num(q)} ${K.n} stood down. They use no oil, steel or upkeep until you bring them back.` }; }
    if (op === 'up') { const have = n.sd[k] || 0; if (q > have) fail(`You only have ${num(have)} ${K.n} stood down.`); n.sd[k] = have - q; n.sdBack = n.sdBack || {}; const id = rid(); n.sdBack[id] = { k, q, ready: W.now + tq(W, STANDBY.backMin * MIN) }; touch(W, u); return { msg: `${num(q)} ${K.n} are returning to service. They will be ready in ${STANDBY.backMin} minutes.` }; }
    if (op === 'disband') { const from = (n.sd[k] || 0) >= q ? 'sd' : 'active', have = from === 'sd' ? n.sd[k] : (n[k] || 0); if (q > have) fail(`You only have ${num(have)} ${K.n}.`); if (from === 'sd') n.sd[k] -= q; else n[k] -= q;
      const st = Math.floor(q * K.scrap * STANDBY.scrapF); if (st) n.res.steel = (n.res.steel || 0) + st; log(n, `${num(q)} ${K.n} disbanded${st ? ` (${num(st)} steel recovered)` : ''}.`, W); touch(W, u); return { msg: `${num(q)} ${K.n} disbanded for good${st ? `. ${num(st)} steel recovered as scrap` : ''}.` }; }
    fail('Unknown order.'); }
  function sdTick(W, u) { const n = W.A[u], B = n.sdBack; if (!B) return false; let ch = false; for (const [id, b] of Object.entries(B)) if (b.ready <= W.now) { n[b.k] = (n[b.k] || 0) + b.q; delete B[id]; ch = true; note(W, u, 'war', `🎖 ${num(b.q)} ${STANDBY.k[b.k].n} are back in service.`); } if (!Object.keys(B).length) delete n.sdBack; return ch; }
  function reserve(W, u, a) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const R_ = UPG.reserve;
    if (a === 'train') { if (left(W, n, 'reserve')) fail(`The training camps are busy: ${fmtT(left(W, n, 'reserve'))}.`); const b = recruitBatch(n) * 2, room = reserveCap(n) - (n.reserve || 0); if (room <= 0) fail(`Your reserve is full (${num(reserveCap(n))}, half your army limit).`); const q = Math.min(b, room), c = Math.round(q * R_.cash * cheap(n)); if ((n.cash || 0) < c) fail(`Training ${num(q)} reservists costs ${money(c)}.`);
      n.cash -= c; n.reserve = (n.reserve || 0) + q; n.cd.reserve = W.now + tq(W, R_.cdMin * MIN); touch(W, u); return { msg: `${num(q)} reservists trained.` }; }
    if (a === 'call') { if (!(n.reserve > 0)) fail('You have no reservists to call up.'); const hit = Object.values(n.hitBy || {}).some(t => W.now - t < 24 * HOUR); if (!wars(W, u).length && !hit) fail('Reserves can only be called up when you are at war or were attacked in the last day.');
      if (left(W, n, 'callup')) fail(`Your last call-up is still being organised: ${fmtT(left(W, n, 'callup'))}.`); const q = n.reserve; n.troops = (n.troops || 0) + q; n.reserve = 0; n.cd.callup = W.now + tq(W, R_.callMin * MIN); n.approval = clamp(n.approval - 1, 0, 100); log(n, `${num(q)} reservists called up.`, W); touch(W, u); return { msg: `${num(q)} reservists have joined the army.` }; }
    fail('Unknown order.'); }
  // once per tick: finish infrastructure, and for every full hour pay trade routes and run the refineries
  function upTick(W, u) { const n = W.A[u], U = n.up; if (!U) return false; let ch = false;
    if (U.build && U.build.ready <= W.now) { const k = U.build.k, to = U.build.lv; U.infra = { ...(U.infra || {}), [k]: (U.infra || {})[k] || W.now }; if (to != null) U.il = { ...(U.il || {}), [k]: clamp(to, 1, INFRA_LV) }; /* a build started before levels existed was paid in full: it finishes at level 5 */ delete U.build; ch = true;
      if (UPG.infra.list[k]) { const I_ = UPG.infra.list[k], lv = infraLv(n, k), txt = `${I_.ic} ${I_.n}: level ${lv} of ${INFRA_LV} is finished. ${infraDesc(k, lv)}`; note(W, u, 'economy', txt); log(n, txt); } }
    const rts = routesOf(W, u), rf = lvlL(n, 'refine'); if (!rts.length && !(rf && U.ref && (U.ref.oil || U.ref.food))) { if (U.hT) { delete U.hT; ch = true; } return ch; }
    if (!U.hT) { U.hT = W.now; return true; } const hrs = Math.min(12, Math.floor((W.now - U.hT) / tq(W, HOUR))); if (hrs < 1) return ch; U.hT += hrs * tq(W, HOUR); if (W.now - U.hT > tq(W, HOUR)) U.hT = W.now;
    let earn = 0; for (const v of routeTop(W, u)) earn += routePay(W, u, v) * hrs; if (earn) { n.cash += earn; n.rev = (n.rev || 0) + earn; U.rEarn = (U.rEarn || 0) + earn; }
    if (rf && U.ref) { const R_ = UPG.lvl.list.refine; if (U.ref.oil) { const full = Math.max(R_.oil * rf, Math.floor((n.res.oil || 0) * R_.share * rf)), q = Math.min(full * hrs, Math.max(0, Math.floor((n.res.oil || 0) - consumption(n).oil * 36))); if (q > 0) { n.res.oil -= q; n.res.goods = (n.res.goods || 0) + Math.floor(q * R_.yield); } }
      if (U.ref.food) { const full = Math.max(R_.food * rf, Math.floor((n.res.food || 0) * R_.share * rf)), q = Math.min(full * hrs, Math.max(0, Math.floor((n.res.food || 0) - consumption(n).food * 72))); if (q > 0) { n.res.food -= q; n.pop = Math.min(Math.max(n.pop, popCap(W, u)), n.pop * (1 + R_.pop * rf * (q / full) * ((n.popSlow || 0) > W.now ? POPSLOW.f : 1))); } } }
    return true; }
  // nuclear prices: test and Chaos worlds keep the old flat price; everywhere else it is the minimum or a multiple of your own tax income, whichever is more
  const nukeFlat = W => !!(W.cfg && (W.cfg.chaos || W.cfg.nukeTest));
  const incCost = (W, u, B) => nukeFlat(W) ? B.cash0 : Math.max(B.cash, W.A[u] ? Math.round(pxInc(W, u) * B.inc / 1e6) * 1e6 : 0);
  const dirtyCost = (W, u) => incCost(W, u, DIRTY), warheadCost = (W, u) => incCost(W, u, WARHEAD);
  // Dec 11 (owner): a player away for IDLE_D days is fair game: attacking them adds no aggression. The server sets n.idle (when they were last seen).
  const IDLE_D = 7, idleN = n => false; // Dec 12 (owner): no more 💤 fair-game perk. n.idle now only blocks attacks while the land fades back to unclaimed
  const AI_AGGR_CAP = 34, addAggr = (W, me, v, x) => { const d = W.A[v]; if (!(x > 0) || idleN(d)) return me.aggr || 0; x *= (1 - UPG.min.list.foreign.f * minL(me, 'foreign')) * (1 - legendF(me, 'dipl')); const a = me.aggr || 0; return Math.min(100, d && d.ai ? Math.max(a, Math.min(AI_AGGR_CAP, a + x)) : a + x); };
  const aggrScale = (W, v) => { const d = W.A[v]; return !d ? 1 : idleN(d) ? 0 : d.ai ? (d.ai.boss ? 0 : 1 / 3) : NOADM ? 1 : 4 / 3; }; // in a season, attacking a player adds a quarter less aggression: a week of war should not make everyone a rogue state
  const PACT_CAUSE = { h: 24, noteH: 6 };
  // an attack on one is an attack on all: everyone in the victim's alliance (and its pact allies) gets a just cause against the attacker, and is told
  function rallyAllies(W, u, v, how) { const me = W.A[u], d = W.A[v]; if (!me || !d || u === v) return; const b = blocOf(W, v), set = new Set([...(b ? b.members || [] : []), ...allies(W, v)]); set.delete(v); set.delete(u);
    if (b && (b.members || []).includes(u)) return; let told = 0; const until = W.now + tq(W, PACT_CAUSE.h * HOUR);
    for (const m of set) { const n = W.A[m]; if (!n || pact(W, m, u, 'ally')) continue; n.cb = n.cb || {}; const fresh = !((n.cb[u] || 0) > W.now); n.cb[u] = Math.max(n.cb[u] || 0, until); n.cbT = n.cbT || {};
      if (fresh || W.now - (n.cbT[u] || 0) > tq(W, PACT_CAUSE.noteH * HOUR)) { n.cbT[u] = W.now; told++; note(W, m, 'attack', `🚨 ${me.name} attacked ${d.name}${b ? `, a member of your alliance ${b.name}` : ', your ally'} (${how}). An attack on one is an attack on all: for the next ${PACT_CAUSE.h} hours you have a just cause to strike ${me.name}, and fighting them adds no aggression (your people still dislike heavy bombardment: each heavy weapon you fire costs a little approval).`); } touch(W, m); }
    if (told) { me.cbOut = me.cbOut || {}; if (W.now - (me.cbOut[v] || 0) > tq(W, PACT_CAUSE.noteH * HOUR)) { me.cbOut[v] = W.now; note(W, u, 'war', `⚠ ${d.name} ${b ? `belongs to the alliance ${b.name}` : 'has allies'}. Your attack gave ${told} of its ${told === 1 ? 'ally' : 'allies'} a just cause to strike you for ${PACT_CAUSE.h} hours.`); if (b) news(W, u, `🚨 ${me.name} attacked ${d.name}. The alliance ${b.name} has been called to its defence.`); } } }
  const aggrHit = (W, u, v, how) => { (W.hits = W.hits || []).push({ u, v, how }); const d = W.A[v]; if (d) { d.hitBy = d.hitBy || {}; d.hitBy[u] = W.now; } try { rallyAllies(W, u, v, how); } catch (e) {} };
  // did v hit u (any battle, air or missile strike, or nuke) in the last 24 hours?
  const hitRecently = (W, u, v) => { const n = W.A[u], a = W.A[v]; if (!n || !a) return false; return (n.hitBy && W.now - (n.hitBy[v] || 0) < 24 * HOUR) || (a.out || []).some(e => e.type === 'battle' && e.to === u && W.now - e.t < 24 * HOUR); };
  // fighting back is not aggression: u is defending against v if v started this war on u, joined it against u's pact, or v hit u or one of u's allies in the last day
  function defending(W, u, v) {
    if (W.A[u] && W.A[u].cb && (W.A[u].cb[v] || 0) > W.now) return true; // caught their spies: a just cause for 24 hours
    const mine = R(W, u, v), theirs = R(W, v, u), since = warSince(W, u, v);
    if (mine.def) return true;
    for (const a of allies(W, u)) if (hitRecently(W, a, v)) return true;
    if (since && (mine.war || 0) === since && (mine.war || 0) > (theirs.war || 0)) return false; // you started this war: you stay the aggressor
    return (since && (theirs.war || 0) === since) || hitRecently(W, u, v);
  }
  // XP for repeatable actions with no cooldown (trades, donations): only once per window per kind, so spamming tiny amounts can't buy rank
  const xpOnce = (W, u, key, ms, x) => { const n = W.A[u]; if (!n) return; n.xpT = n.xpT || {}; if (n.xpT[key] > W.now - ms) return; for (const k in n.xpT) if (n.xpT[k] <= W.now - 6 * HOUR) delete n.xpT[k]; n.xpT[key] = W.now; gainXP(W, u, x); };
  // projects that only make your people happier (approval, stability, health, education) earn double XP, so they are worth building for your ranking
  const softFx = fx => !!fx && Object.keys(fx).length > 0 && Object.keys(fx).every(k => ['ap', 'st', 'health', 'edu', 'xp'].includes(k) || (k === 'gdp' && fx[k] <= 1.02)), softX = fx => softFx(fx) ? 2 : 1;
  function gainXP(W, u, x) { const n = W.A[u]; const b = rankOf(n.xp); n.xp = (n.xp || 0) + Math.round(x * W.cfg.xp * fxMul(n, 'xp') * (1 + CATCH.xp * catchF(W, u))); const a = rankOf(n.xp);
    if (a > b) { let cash = 0; if (!n.ai) { for (let r = b + 1; r <= a; r++) cash += promoCash(r); n.cash += cash; n.approval = clamp(n.approval + 5, 0, 100); n.stability = clamp(n.stability + 5, 0, 100); }
      news(W, u, `${n.name} has risen to the rank of ${RANKS[a][1]}.`); W.promoted = RANKS[a][1]; note(W, u, 'rank', `You have been promoted to ${RANKS[a][1]}.${cash ? ` Promotion reward: ${money(cash)}, approval +5, stability +5.` : ''}`); } }
  // an achievement is earned once and pays XP and cash
  function achGrant(W, u, k) { const n = W.A[u]; if (!n || !ACH[k]) return false; n.ach = n.ach || {}; if (n.ach[k]) return false; n.ach[k] = W.now; const t = ACH_TIER[k] || 1, xp = ACH_XP[t - 1], cash = n.ai ? 0 : Math.round(Math.max(2e6, (n.gdp || 0) * .02) * t / 1e5) * 1e5;
    n.cash += cash; note(W, u, 'rank', `🏅 Achievement unlocked: ${ACH[k][0]}! Reward: +${num(xp)} XP${cash ? ` and ${money(cash)}` : ''}.`); log(n, `Achievement unlocked: ${ACH[k][0]} (+${num(xp)} XP${cash ? `, ${money(cash)}` : ''}).`, W); gainXP(W, u, xp); touch(W, u); return true; }
  const touch = (W, ...us) => us.forEach(u => W.changed.add(u));
  // a nation is conquered: remove it and every reference to it; the server deletes the document and tells the player
  function fallNation(W, v, info) {
    const d = W.A[v]; if (!d) return;
    delete W.A[v]; W.changed.delete(v);
    for (const [u, n] of Object.entries(W.A)) if (n.rel && n.rel[v]) { delete n.rel[v]; W.changed.add(u); }
    W.OWN = computeOwn(W.A); W.fallen.push({ id: v, t: W.now, ...info });
  }
  function setRel(n, v, k, t) { n.rel = n.rel || {}; n.rel[v] = { ...(n.rel[v] || {}), [k]: t }; }

  function normalize(n) {
    for (const k of ['cards', 'log', 'out', 'trades', 'seen', 'gdpHist']) if (!Array.isArray(n[k])) n[k] = [];
    for (const k of ['cd', 'hexes', 'rel', 'cnt']) if (!n[k] || typeof n[k] !== 'object') n[k] = {};
    for (const k of ['fort', 'train', 'infra', 'tech']) if (!Number.isFinite(n[k])) n[k] = 0;
    n.res = { food: 0, oil: 0, steel: 0, goods: 0, mun: 0, ...(n.res || {}) }; if (!n.munInit) { n.res.mun = Math.max(n.res.mun || 0, MUN.start); n.munInit = 1; } n.budget = budget(n);
    for (const [k, v] of [['ships', 0], ['air', 0], ['spies', 0], ['debt', 0], ['unemp', 6], ['infl', 2], ['health', 50], ['edu', 50], ['iq', 50], ['morale', 70]]) if (typeof n[k] !== 'number' || !isFinite(n[k])) n[k] = v;
    return n;
  }

  // a newcomer boxed in by big empires gets up to 2 neighbouring provinces from empires that are over their administration capacity
  function starterRoom(W, u) {
    const n = W.A[u]; if (!n) return 0; const free = land(n.cap).filter(k => !W.OWN[k]).length; let need = Math.max(0, 2 - free), got = 0; if (!need) return 0;
    const cand = land(n.cap).map(k => [k, W.OWN[k]]).filter(([k, o]) => o && !o.cap && o.u !== u && W.A[o.u] && !(W.A[o.u].ai && W.A[o.u].ai.boss) && adminState(W, o.u).over > 0)
      .sort((x, y) => (devLvl(W.A[x[1].u], x[0]) - devLvl(W.A[y[1].u], y[0])) || (adminState(W, y[1].u).over - adminState(W, x[1].u).over));
    for (const [k, o] of cand) { if (got >= need) break; const d = W.A[o.u]; delete d.hexes[k]; delete d.hexes[String(k)]; if (d.dev) delete d.dev[k]; if (d.conq) delete d.conq[k]; n.hexes[k] = W.now; got++;
      log(d, `${pname(k)} was handed to the newly founded ${n.name}: your empire was over its administration capacity, so this costs you nothing.`, W); note(W, o.u, 'diplo', `${pname(k)} was handed to the new nation ${n.name}. Your empire was over its administration capacity, so you lose no output.`); touch(W, o.u); }
    if (got) { W.OWN = computeOwn(W.A); log(n, `Neighbouring empires handed you ${got} province${got > 1 ? 's' : ''} so you have room to grow.`, W); } return got;
  }
  function found(W, u, o) {
    if (W.A[u]) fail('You already lead a nation.');
    if (typeof o.name !== 'string') fail('Choose a name for your nation.');
    const name = o.name.trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 28 || !/^[\p{L}\p{N} .,'&()-]+$/u.test(name)) fail('Choose a name of 2–28 letters, numbers and basic punctuation.');
    if (Object.values(W.A).some(n => n.name.toLowerCase() === name.toLowerCase())) fail('That name is already in use.');
    const color = COLORS.includes(o.color) ? o.color : COLORS[0];
    const gov = has(GOV, o.gov) ? o.gov : 'dem';
    const sd = startDist(W), h = Number(o.hex); if (Number.isInteger(h) && P[h] && !W.OWN[h]) { const nr = [...nearSet(h, 1)].find(k => resvHeld(W, k, u)); if (nr != null) fail(nr === h ? resvWhy(W, h, u) : `That is right next to land reserved for another leader. Choose a spot a little further away.`); } if (!Number.isInteger(h) || !startOk(W, h, u)) fail(sd === 2 ? 'Choose unclaimed land that does not border another nation.' : sd === 1 ? 'The map is filling up: choose unclaimed land that does not border another nation.' : sd === 0 ? 'Choose any unclaimed province.' : 'Every province is taken: tap “Pick a good spot for me” to receive land ceded by a larger nation.');
    if (sd < 0) { const d = W.OWN[h].u, dn = W.A[d], soft = cedeSoft(W, d); delete dn.hexes[h]; delete dn.hexes[String(h)]; if (dn.dev) delete dn.dev[h]; if (dn.conq) delete dn.conq[h]; log(dn, `${pname(h)} was ceded to a newly founded nation.`, W); if (soft) note(W, d, 'diplo', `🌍 The world is full, so as the largest nation you ceded ${pname(h)}, one of your least-developed outer provinces, to let a new player join.`); touch(W, d); W.OWN = computeOwn(W.A); }
    const now = W.now;
    const n = W.A[u] = normalize({ v: 4, name, color, gov, created: now, cap: h, hexes: {}, xp: 0, cash: 1e6, pop: 1e5, troops: 300, ships: isCoastal(h) ? 2 : 0, air: 0, spies: 0, tech: 0, train: 0, infra: 0, fort: 0, tax: 20, approval: 60, stability: 60, aggr: 0,
      res: { food: 400, oil: 150, steel: 150, goods: 80 }, cd: {}, cnt: {}, lastTick: now, nextCard: now /* Dec 3: the first decision arrives at once, so a new leader has something to answer */, cards: [], seen: [], log: [], out: [], rel: {}, trades: [], exp: 0, imp: 0,
      budget: { ...DEFBUDGET }, debt: 0, unemp: 6, infl: 2, health: 50, edu: 50, iq: 50, morale: 70, nextElection: gov === 'dem' ? now + W.cfg.electionH * HOUR : 0 });
    W.OWN = computeOwn(W.A); starterRoom(W, u); n.gdp = gdpTarget(W, u); n.gdpHist = [{ t: now, v: n.gdp }];
    news(W, u, `A new nation has been founded: ${name}, in ${pname(h)}.`); touch(W, u);
    W.welcome = `Welcome ${name}, a new nation founded in ${pname(h)}.`;
    return { msg: 'Your nation has been founded.' };
  }

  // would this operation succeed right now? Runs it on a throwaway copy of the nation and world and returns the reason it would fail ('' = it would work)
  function actCheck(W, u, k) { const n = W.A[u]; if (!n) return 'Found a nation first.';
    const n2 = JSON.parse(JSON.stringify(n)), W2 = Object.assign({}, W, { A: Object.assign({}, W.A, { [u]: n2 }), OWN: Object.assign({}, W.OWN), changed: new Set(), news: [], notes: [] });
    try { act(W2, u, k, undefined, () => .5); return ''; } catch (e) { return e && e.user ? e.message : ''; } }
  function act(W, u, k, arg, rng) {
    const n = W.A[u]; if (!n) fail('Found a nation first.');
    const a = ACTS.find(x => x.k === k); if (!a) fail('Unknown operation.');
    if (left(W, n, k)) fail(`${a.n} is available in ${fmtT(left(W, n, k))}.`);
    let msg = '';
    if (k === 'tax' && (n.nukeTax || 0) > W.now) fail(`Your tax collection is suspended for ${fmtT(n.nukeTax - W.now)} after your nuclear strike.`);
    if (k === 'tax') { const v = taxIncome(W, u) * ((n.dtax || 0) > W.now ? 2 : 1); n.cash += v; n.rev = (n.rev || 0) + v; const et = effTax(W, n); if (et > 20) n.approval = clamp(n.approval - (et - 20) * .1, 0, 100); msg = `Collected ${money(v)} in taxes.${et < n.tax ? ` (Your new ${n.tax}% rate applies to collections in ${fmtT(n.taxUp.at + TAX_RAISE_MIN * MIN - W.now)}.)` : ''}`; }
    else if (k === 'prod') { const p = production(W, u); for (const r in p) n.res[r] += p[r] * 2; msg = 'Production boosted: ' + Object.entries(p).filter(e => e[1]).map(([r, v]) => `+${num(v * 2)} ${r}`).join(', ') + '.'; }
    else if (k === 'recruit') { const b = recruitBatch(n), c = b * 150 * cheap(n) * (measure(W, n, 'armsEmb') ? 2 : 1), s = Math.ceil(b / 10); if (n.cash < c || n.res.steel < s) fail(`Requires ${money(c)} and ${num(s)} steel.`); if (n.troops + sdTroops(n) + b > troopCap(n)) fail(`Your population cannot support more soldiers (limit: 4% of population, ${num(troopCap(n))}${sdTroops(n) ? `, including ${num(sdTroops(n))} stood down` : ''}).`); n.cash -= c; n.res.steel -= s; n.troops += b; n.approval = clamp(n.approval - .3, 0, 100); msg = `${num(b)} soldiers enlisted.`; }
    else if (k === 'navy') { if (measure(W, n, 'armsEmb')) fail('A World Council arms embargo is in force: you cannot build warships until it ends.'); if (!hasCoast(W, u)) fail('You need a coastal province to build warships.'); const b = navyBatch(n), c = Math.round(b * 6e4 * cheap(n)), s = b * 30, o = b * 10; if (n.cash < c || n.res.steel < s || n.res.oil < o) fail(`Requires ${money(c)}, ${num(s)} steel and ${num(o)} oil.`); n.cash -= c; n.res.steel -= s; n.res.oil -= o; n.ships += b; msg = `${num(b)} warships commissioned.`; }
    else if (k === 'air') { if (measure(W, n, 'armsEmb')) fail('A World Council arms embargo is in force: you cannot build aircraft until it ends.'); if (n.tech < 2) fail('Reach tech level 2 to build aircraft.'); const b = airBatch(n), c = Math.round(b * 4.5e4 * cheap(n)), g = b * 15, s = b * 10, o = b * 10; if (n.cash < c || n.res.goods < g || n.res.steel < s || n.res.oil < o) fail(`Requires ${money(c)}, ${num(g)} goods, ${num(s)} steel and ${num(o)} oil.`); n.cash -= c; n.res.goods -= g; n.res.steel -= s; n.res.oil -= o; n.air += b; msg = `${num(b)} aircraft delivered.`; }
    else if (k === 'tanks') { if (measure(W, n, 'armsEmb')) fail('A World Council arms embargo is in force: you cannot build tanks until it ends.'); if (n.tech < TANK.tech) fail(`Reach tech level ${TANK.tech} to build tanks.`); const b = tankBatch(n), c = Math.round(b * gp(W, n, LISTED.tank, GDPPX.tank) * cheap(n)), s = b * TANK.steel, o = b * TANK.oil; if (n.cash < c || n.res.steel < s || n.res.oil < o) fail(`Requires ${money(c)}, ${num(s)} steel and ${num(o)} oil.`); n.cash -= c; n.res.steel -= s; n.res.oil -= o; n.tanks = (n.tanks || 0) + b; msg = `${num(b)} tanks rolled off the line (${num(n.tanks)} in all).${(n.pu || {}).armor ? '' : ' Commission an Armored Division under Prestige units on the Military page to use them in an armored assault.'}`; }
    else if (k === 'expand') {
      { const a = adminState(W, u); if (isFinite(a.cap) && a.used + ADMIN.colony > a.cap) fail(`Not enough administration to run another province (${a.used} of ${a.cap} used; a new colony needs ${ADMIN.colony}). Build Administrative offices, rank up, or wait for colonies to become core land after ${coreDays(W, u)} days.`); }
      // any unclaimed province can be settled: land next to yours at the normal price, anywhere else for more (see settleCost)
      { const lw = landCapWhy(W, u, 1); if (lw) fail(lw); }
      let h = null;
      if (arg != null) { h = Number(arg); if (!Number.isInteger(h) || !P[h]) fail('Unknown province.'); if (W.OWN[h]) fail('That province is already claimed.'); if (campAt(W, h)) fail('Rebels are camped there. Clear the camp first (tap the province on the map).'); { const oc = occUntil(W, h); if (oc) fail(`${pname(h)} is occupied after the fighting. It can be settled in ${fmtT(oc - W.now)}.`); const rw = resvWhy(W, h, u); if (rw) fail(rw); } }
      else { const ts = expandTargets(W, u); if (!ts.length) fail('No unclaimed land borders your nation. Tap any unclaimed province on the map to settle it from afar (it costs more the further away it is).');
        const ts2 = ts.filter(x => !campAt(W, x)); if (!ts2.length) fail('Rebels are camped on the only free land beside you. Clear the camp first.'); const pref = ts2.filter(x => !['P', 'D'].includes(P[x].t)); const pool = pref.length ? pref : ts2; h = pool[Math.floor(rng() * pool.length)]; }
      const sc = settleCost(W, u, h), c = sc.cash; if (n.cash < c || n.res.food < 40) fail(`Settling ${pname(h)}${sc.far ? ` (${num(sc.km)} km away)` : ''} requires ${money(c)} and 40 food.`);
      n.cash -= c; n.res.food -= 40; n.hexes[h] = W.now; n.lastStand = 0; W.OWN[h] = { u, ts: W.now }; msg = `Settled ${pname(h)} (${(TYPE[P[h].t] || TYPE.P).n.toLowerCase()}).`; W.selHex = h;
    }
    else if (k === 'research') { const c = researchCost(W, n, u), g = 10 + n.tech * 5; if (n.cash < c || n.res.goods < g) fail(`Requires ${money(c)} and ${num(g)} goods.`); n.cash -= c; n.res.goods -= g; n.tech++; msg = `Tech level ${n.tech} reached.`; }
    else if (k === 'drill') { if (n.train >= maxTrain(n)) fail('Training is at the cap for your rank.'); const o = 10 + n.train * 2; if (n.res.oil < o) fail(`Requires ${num(o)} oil.`); n.res.oil -= o; n.train++; n.morale = clamp(n.morale + 3, 0, 100); msg = `Training raised to ${n.train}.`; }
    else if (k === 'infra') { const c = infraCost(n, W, u), s = 20 + n.infra * 10; if (n.cash < c || n.res.steel < s) fail(`Requires ${money(c)} and ${num(s)} steel.`); n.cash -= c; n.res.steel -= s; n.infra++; msg = `Infrastructure level ${n.infra}.`; }
    else if (k === 'fort') { const c = fortCost(n, W, u), s = 30 + n.fort * 15; if (n.cash < c || n.res.steel < s) fail(`Requires ${money(c)} and ${num(s)} steel.`); n.cash -= c; n.res.steel -= s; n.fort++; msg = `Fortifications level ${n.fort}.`; }
    else if (k === 'spies') { if (n.spies >= spyCap(n)) fail(`Your intelligence agency is at capacity (${num(spyCap(n))} agents for your rank).`); const c = 8e4; if (n.cash < c) fail(`Requires ${money(c)}.`); n.cash -= c; n.spies = Math.min(spyCap(n), n.spies + 2); msg = `Two agents completed training. You now have ${n.spies}.`; }
    else if (k === 'rally') { const c = rallyCost(n); if (n.cash < c) fail(`Requires ${money(c)}.`); n.cash -= c; n.approval = clamp(n.approval + 6, 0, 100); msg = 'Your address was well received. Approval rose.'; }
    else if (k === 'campaign') { if (n.gov !== 'dem') fail('Only democracies hold elections.'); if (!n.nextElection || n.nextElection - W.now > 24 * HOUR) fail('Campaigning opens 24 hours before the election.'); if ((n.campaign || 0) >= 12) fail('Your campaign is already at full strength.'); const c = campaignCost(n); if (n.cash < c) fail(`Requires ${money(c)}.`); n.cash -= c; n.campaign = (n.campaign || 0) + 3; msg = `Campaign rallies held across the country. Projected vote +3% (total +${n.campaign}%).`; }
    else if (k === 'daily') { const st = n.streak && W.now - n.streak.t < 48 * HOUR ? n.streak.c + 1 : 1; n.streak = { c: st, t: W.now }; const sm = streakMult(st); const v = Math.round(dailyGrant(n) * sm); n.cash += v; if (st % 7 === 0) gainXP(W, u, 100); n.res.food += 100; n.res.oil += 60; n.res.steel += 60; n.res.goods += 30; msg = `Received a ${money(v)} grant and supplies.${st > 1 ? ` Day ${st} streak: ×${sm.toFixed(2)}${st % 7 === 0 ? ' — weekly bonus!' : '.'}` : ''}`; }
    n.cd[k] = (k === 'expand' && quickSettle(W, n, u)) ? W.now : W.now + tq(W, a.cd * MIN * W.cfg.cd * (1 - legendF(n, 'logi')) * (1 - CATCH.cd * catchF(W, u)) * (1 - fastStart(W, n))); n.cnt[k] = (n.cnt[k] || 0) + 1; gainXP(W, u, a.xp); log(n, msg, W); touch(W, u);
    return { msg };
  }

  function applyEff(W, u, e, rng) {
    const n = W.A[u];
    if (e.risk != null) { const ok = rng() < e.risk; applyEff(W, u, ok ? e.ok : e.bad, rng); return ok; }
    for (const [k, v] of Object.entries(e)) {
      if (k === 'tr') n.cash += v * taxIncome(W, u);
      else if (k === 'debt') { const amt = v * taxIncome(W, u); n.debt += amt; n.cash += amt; }
      else if (k === 'ap') n.approval = clamp(n.approval + v, 0, 100);
      else if (k === 'st') n.stability = clamp(n.stability + v, 0, 100);
      else if (k === 'pop') n.pop = Math.max(1000, n.pop * (1 + v / 100));
      else if (k === 'gdp') n.gdp = Math.max(1e5, n.gdp * (1 + v / 100));
      else if (k === 'troops') n.troops = Math.max(0, Math.min(troopCap(n), n.troops + v));
      else if (k === 'ships' || k === 'air' || k === 'spies') n[k] = Math.max(0, n[k] + v);
      else if (k === 'tech' || k === 'infra' || k === 'fort') n[k] = Math.max(0, n[k] + v);
      else if (k === 'train') n.train = clamp(n.train + v, 0, maxTrain(n));
      else if (k === 'aggr') { n.aggr = clamp((n.aggr || 0) + v, 0, 100); rogueCheck(W, u); }
      else if (k === 'unemp') n.unemp = clamp(n.unemp + v, 1, 40);
      else if (k === 'infl') n.infl = clamp(n.infl + v, -2, 80);
      else if (k === 'health' || k === 'edu' || k === 'morale') n[k] = clamp(n[k] + v, 0, 100);
      else if (has(RES, k)) n.res[k] = Math.max(0, n.res[k] + v);
      else if (k === 'boost' && v && v.h > 0) { const b = { t: W.now, until: W.now + tq(W, v.h * HOUR), src: W._src || '' }; for (const x of BOOST_KEYS) if (v[x] != null) b[x] = v[x];
        // separate bonuses stack (their combined total is capped, see BOOST_CAP); only the SAME bonus again (same source, or the same effect with no named source) refreshes its timer instead of doubling
        const same = o => b.src ? o.src === b.src : !o.src && BOOST_KEYS.every(x => o[x] === b[x]);
        const old = (n.boosts || []).find(o => o.until > W.now && same(o)); if (old) b.until = Math.max(b.until, old.until);
        bEndKeep(n, W.now); n.boosts = (n.boosts || []).filter(o => o.until > W.now && !same(o)); n.boosts.push(b); n.boosts = n.boosts.slice(-16); }
    }
    return true;
  }
  function addCard(W, u, rng) {
    const n = W.A[u];
    if (!n.chain && !n.cards.some(c => String(c.i).startsWith('ch:')) && rng() < .18) { const recent = n.seenCh || []; const opts = CHAIN_STARTS.filter(k => !recent.includes(k)); if (opts.length) { const k = opts[Math.floor(rng() * opts.length)]; n.cards.push({ id: rid(), i: 'ch:' + k }); n.seenCh = [k, ...recent].slice(0, CHAIN_STARTS.length - 3); return; } }
    /* a legendary incident: once per nation per world */
    if (rng() < LEGEND_P && !n.cards.some(c => String(c.i).startsWith('lg:'))) { const left = Object.keys(LEGENDS).filter(k => !(n.leg || []).includes(k)); if (left.length) { const k = left[Math.floor(rng() * left.length)]; n.leg = [...(n.leg || []), k]; n.cards.push({ id: rid(), i: 'lg:' + k }); return; } } const used = new Set([...n.cards.map(c => c.i), ...(n.seen || [])]);
    let pool = CARDS.map((c, i) => i).filter(i => !used.has(i) && condOk(W, u, CARDS[i].c));
    if (!pool.length) pool = CARDS.map((c, i) => i).filter(i => !n.cards.some(c => c.i === i) && condOk(W, u, CARDS[i].c));
    if (!pool.length) return;
    const weighted = []; for (const i of pool) { weighted.push(i); if (CARDS[i].c) weighted.push(i, i); }
    const i = weighted[Math.floor(rng() * weighted.length)];
    n.cards.push({ id: rid(), i }); n.seen = [i, ...(n.seen || [])].slice(0, Math.max(60, Math.round(CARDS.length * .75))); /* no repeats until three quarters of the library has been seen */
  }
  // Dec 8: ADVISOR. With n.autoDec on, the advisor answers pending decisions each tick. It scores every option (a gamble counts as its average, minus a little for the risk)
  // and takes the best. Advisor answers earn ADV.xp instead of 20 XP and never pay the desk-cleared bonus, so answering yourself is still worth more.
  const ADV = { xp: 10, riskPen: 1.5, w: { tr: 4, debt: -2, ap: 1, st: 1, pop: 2, gdp: 3, troops: .002, ships: .3, air: .3, spies: .5, tech: 4, infra: 4, fort: 3, train: 2, aggr: -1 } };
  const advScore = e => { if (!e) return 0; if (e.risk != null) return e.risk * advScore(e.ok) + (1 - e.risk) * advScore(e.bad) - ADV.riskPen; let v = 0; for (const [k, x] of Object.entries(e)) if (typeof x === 'number' && ADV.w[k]) v += x * ADV.w[k]; return v; };
  function advise(W, u, rng) { const n = W.A[u]; let k = 0; for (const c of (n.cards || []).slice()) { const card = getCard(c.i); if (!card || !card.o || !card.o.length) { n.cards = n.cards.filter(x => x.id !== c.id); continue; }
      let bi = 0, bs = -Infinity; card.o.forEach((o, i) => { const sc = advScore(o[1]); if (sc > bs) { bs = sc; bi = i; } }); try { decide(W, u, c.id, bi, rng, true); k++; } catch (e) { break; } } return k; }
  function autoDec(W, u, c) { const n = W.A[u]; if (!n) fail('Found a nation first.'); n.autoDec = !!c.on; touch(W, u); return { msg: n.autoDec ? 'Your advisor will now answer decisions for you.' : 'You are answering decisions yourself again.' }; }
  /* Dec 9: the same decision does not play out the same way for every nation.
     ODDS: a gamble's chance moves with approval, stability and technology (at most +13 / -8 points, and always between 5% and 95%).
     GAINS: each government gets a quarter more (rounded up, at least +1) out of what it is good at: democracies from approval gains, dictatorships and monarchies from stability gains,
     communist states from goods, food and steel. Losses are never changed. */
  const LEGEND_P = .033, DECFX = { gain: 1.25, dem: ['ap'], dic: ['st'], mon: ['st'], com: ['goods', 'food', 'steel'] };
  const riskAdj = n => !n ? 0 : (n.approval >= 70 ? .05 : n.approval < 35 ? -.05 : 0) + (n.stability >= 70 ? .03 : n.stability < 35 ? -.03 : 0) + Math.min(.05, Math.log10(1 + Math.max(0, n.tech || 0)) * .025);
  function decFx(n, e) { if (!e || typeof e !== 'object' || !n) return e; if (e.risk != null) return { ...e, risk: Math.round(clamp(e.risk + riskAdj(n), .05, .95) * 100) / 100, ok: decFx(n, e.ok), bad: decFx(n, e.bad) };
    const ks = has(DECFX, n.gov) && Array.isArray(DECFX[n.gov]) ? DECFX[n.gov] : null; if (!ks) return e; let o = null; for (const k of ks) if (typeof e[k] === 'number' && e[k] > 0) { o = o || { ...e }; o[k] = Math.max(e[k] + 1, Math.ceil(e[k] * DECFX.gain - 1e-9)); } /* whole numbers, always at least one extra point */ return o || e; }
  function decide(W, u, id, o, rng, auto) {
    const n = W.A[u]; if (!n) fail('Found a nation first.');
    const c = n.cards.find(x => x.id === id); if (!c) fail('That decision is no longer pending.');
    const card = getCard(c.i), oi = Number(o); if (!card || !Number.isInteger(oi) || oi < 0 || oi >= card.o.length) fail('Invalid choice.'); const opt = card.o[oi];
    W._src = card.t; const ok = applyEff(W, u, decFx(n, opt[1]), rng); W._src = ''; n.cards = n.cards.filter(x => x.id !== id); n.cnt.decide = (n.cnt.decide || 0) + 1; gainXP(W, u, auto ? ADV.xp : 20);
    let clear = '';
    if (!n.cards.length && !auto) { const bonus = Math.round(taxIncome(W, u)); n.cash += bonus; n.approval = clamp(n.approval + 1, 0, 100); gainXP(W, u, 15); clear = ` Desk cleared: +${money(bonus)}, +1 approval and 15 bonus XP.`; }
    if (opt[2] && CHAINS[opt[2]]) n.chain = { k: opt[2], at: W.now + tq(W, (30 + Math.floor(rng() * 30)) * MIN) }; // the story continues later
    const msg = `${auto ? 'Your advisor decided. ' : ''}${card.t}: ${opt[0]}${opt[1].risk != null ? (ok ? ' — it succeeded.' : ' — it backfired.') : '.'}`; log(n, msg, W); touch(W, u);
    return { msg: msg + clear, ok, clear: !!clear };
  }

  // ARMORED ASSAULT: tanks and APCs instead of a plain infantry invasion. Hits 60% harder, loses about half as many troops and kills more defenders,
  // but burns steel (one per five troops) and three times the oil, needs a land route (a border or a march), and wrecks two development levels of what it takes, with half the loot.
  // An infantry invasion takes a province with its development intact.
  const ARMOR = { atkL: [1, 1.4, 1.6, 1.8], lossL: [1, .6, .5, .4], lossD: 1.3, per: 250, tankLoss: .35, steel: .2, oilX: 3, drop: 2, loot: .5, routes: ['land', 'march'] };
  const armorLv = n => Math.min(3, (n && n.pu && n.pu.armor) || 0);
  const armorWhy = (rt, n) => !armorLv(n) ? 'Commission an Armored Division (Prestige units, Military page) to unlock the armored assault.' : !((n.tanks || 0) > 0) ? 'You have no tanks. Build some on the Operations page.' : ARMOR.routes.includes(rt) ? null : 'Tanks need a land route: a border or a march. Use infantry for sea, overseas and airborne invasions.';
  // how much of an assault of X troops the tanks carry, and what that does
  const armorOf = (n, X) => { const lv = armorLv(n), tk = Math.min(n.tanks || 0, Math.ceil(X / ARMOR.per)), cov = Math.min(X, tk * ARMOR.per), sh = X > 0 ? cov / X : 0; return { lv, tk, cov, sh, atk: (cov * ARMOR.atkL[lv] + (X - cov)) / Math.max(1, X), loss: 1 - sh * (1 - ARMOR.lossL[lv]), lossD: 1 + sh * (ARMOR.lossD - 1) }; };
  function attack(W, u, h, X, AIR, rng, mkVassal, mode) { dropShield(W.A[u]); const ARM = mode === 'armor', PARA = mode === 'para', LND = mode === 'landing';
    const me = W.A[u]; h = Number(h); if (!Number.isInteger(h) || !P[h]) fail('Unknown province.'); const why = canAttack(W, u, h, !!mkVassal); if (why) fail(why); { const mw = modeWhy(W, u, h, mode); if (mw) fail(mw); }
    X = Math.floor(Number(X)); AIR = Math.max(0, Math.floor(Number(AIR) || 0));
    if (!(X >= 10) || X > me.troops) fail('Commit at least 10 troops, and no more than you have.');
    if (AIR > me.air) fail('You do not have that many aircraft.');
    const RCH = modeRoute(W, u, h, mode) || reachBy(W, u, h), rt = RCH.rt, SEA = rt === 'sea' || rt === 'ocean', OCEAN = rt === 'ocean', MARCH = rt === 'march', AIRB = rt === 'air', perShip = PER_SHIP[rt] || 0, shipsNeeded = SEA ? Math.ceil(X / perShip) : 0;
    if (AIRB && AIR * AIRBORNE.per < X) fail(`An airborne invasion of ${num(X)} troops needs ${num(Math.ceil(X / AIRBORNE.per))} aircraft to fly them in (${num(AIRBORNE.per)} troops each). Commit more aircraft or fewer troops.`);
    if (shipsNeeded > me.ships) fail(`${OCEAN ? 'An overseas' : 'A sea'} invasion of ${num(X)} troops needs ${num(shipsNeeded)} warships to carry them (${num(perShip)} troops each). You have ${me.ships}.`);
    if (ARM) { const w = armorWhy(rt, me); if (w) fail(w); } const AO = ARM ? armorOf(me, X) : null;
    const c = atkCost(W, X, me), cx = routeCostX(RCH, me); c.cash = Math.round(c.cash * cx); c.oil = Math.ceil(c.oil * cx * (ARM ? 1 + (ARMOR.oilX - 1) * AO.sh : 1)); c.food = Math.ceil(c.food * cx); c.steel = ARM ? Math.ceil(AO.cov * ARMOR.steel) : 0; if (me.cash < c.cash || me.res.oil < c.oil + AIR * 2 || me.res.food < c.food || (me.res.steel || 0) < c.steel) fail(`This operation requires ${money(c.cash)}, ${num(c.oil + AIR * 2)} oil${c.steel ? `, ${num(c.steel)} steel` : ''} and ${num(c.food)} food.`);
    const v = owner(W, h), d = W.A[v];
    me.cash -= c.cash; me.res.oil -= c.oil + AIR * 2; me.res.food -= c.food; me.res.steel -= c.steel; me.cd.attack = W.now + tq(W, 15 * MIN); if (PARA) me.cd.para = W.now + tq(W, PARAX.cdMin * MIN); if (LND) me.cd.landing = W.now + tq(W, LANDX.cdMin * MIN); me.regroup = W.now + tq(W, (OCEAN || AIRB ? 60 : MARCH ? 45 : 30) * MIN); const retal = defending(W, u, v); me.aggr = addAggr(W, me, v, rogue(W, d) ? 0 : retal ? 0 : Math.round((hitRecently(W, u, v) ? 5 : W.m.aggrPerAttack * (measure(W, d, 'guarantee') ? 2 : 1)) * aggrScale(W, v))); rogueCheck(W, u);
    me.approval = clamp(me.approval - (me.gov === 'dem' ? 4 : me.gov === 'dic' ? 1 : 2), 0, 100); me.stability = clamp(me.stability - 1.5, 0, 100);
    if (AIRB && !PARA) { const fr = hexesOf(W, u).slice().sort((a, b) => kmBetween(+a, h) - kmBetween(+b, h))[0] ?? me.cap; (W.strikeFx = W.strikeFx || []).push({ id: rid(), by: u, byName: me.name, to: v, toName: d.name, from: +fr, h, place: pname(h), kind: 'air', heavy: 'airlift', n: clamp(Math.ceil(AIR / 20), 3, 6), lost: 0, hits: 1, icept: 0, target: 'airlift', noburn: 1, t: W.now }); } /* Dec 6: airborne invasions show their transports flying in and landing */
    if (PARA || LND) { const fr = PARA ? (hexesOf(W, u).slice().sort((a, b) => kmBetween(+a, h) - kmBetween(+b, h))[0] ?? me.cap) : (coastOf(W, u).slice().sort((a, b) => kmBetween(+a, h) - kmBetween(+b, h))[0] ?? me.cap);
      (W.strikeFx = W.strikeFx || []).push({ id: rid(), by: u, byName: me.name, to: v, toName: d.name, from: +fr, h, place: pname(h), kind: PARA ? 'air' : 'sea', heavy: PARA ? 'para' : 'landing', n: PARA ? clamp(Math.ceil(AIR / 15), 3, 7) : clamp(Math.ceil((me.ships || 0) / 10), 3, 6), lost: 0, hits: 1, icept: 0, target: mode, noburn: PARA ? 1 : 0, t: W.now }); }
    const result = { h, v, X, air: AIR, route: rt, km: RCH.km, naval: null, mode: ARM ? 'armor' : PARA ? 'para' : LND ? 'landing' : 'inf', tanks: ARM ? AO.tk : 0, cov: ARM ? AO.cov : 0 };
    if (ARM) (W.armFx = W.armFx || []).push({ id: rid(), by: u, to: v, from: me.cap, h, t: W.now }); /* seen on every globe: the tanks roll out from beside the capital */
    // 1) naval battle for sea invasions
    if (SEA && d.ships > 0) {
      const atkN = me.ships * 25 * techF(me) * (.85 + rng() * .3), defN = navalDefense(W, h) * (.9 + rng() * .2), rn = defN / (atkN + defN);
      const lostA = Math.min(me.ships, Math.round(me.ships * rn * .4)), lostD = Math.min(d.ships, Math.round(d.ships * (1 - rn) * .4));
      me.ships -= lostA; d.ships -= lostD; result.naval = { win: atkN > defN, atk: Math.round(atkN), def: Math.round(defN), lostA, lostD };
      if (atkN <= defN) {
        const drowned = Math.round(X * .2); me.troops -= drowned;
        Object.assign(result, { win: false, atk: 0, def: Math.round(defN), lossA: drowned, lossD: 0, loot: 0, airLostA: 0, airLostD: 0 });
        aggrHit(W, u, v, 'battle'); pushOut(W, u, { type: 'battle', to: v, h, X, win: false, lossA: drowned, lossD: 0, loot: 0, sea: 1, ocean: OCEAN ? 1 : 0 });
        log(d, `Your navy turned back ${OCEAN ? 'an overseas' : 'a sea'} invasion of ${pname(h)} by ${me.name}.`, W); note(W, v, 'attack', `Your navy repelled a sea invasion of ${pname(h)} by ${me.name}.`);
        news(W, u, `${d.name}'s navy repelled a sea invasion of ${pname(h)} by ${me.name}.`); gainXP(W, u, 5); touch(W, u, v);
        result.sanctioned = sanctioned(me); return { msg: 'Defeat at sea.', battle: result };
      }
    }
    // 1b) airborne: the defender's air force shoots down some transports before the drop, and the troops aboard are lost
    if (AIRB) { const shot = d.air > 0 ? Math.min(AIR, Math.round(AIR * d.air / (d.air + AIR * 1.5) * (.15 + rng() * .2))) : 0, lostX = Math.min(X, shot * AIRBORNE.per);
      me.air -= shot; me.troops -= lostX; X -= lostX; AIR -= shot; result.airdrop = { shot, lostX };
      if (X < 10) { Object.assign(result, { win: false, atk: 0, def: 0, lossA: lostX, lossD: 0, loot: 0, airLostA: shot, airLostD: 0 });
        aggrHit(W, u, v, 'battle'); pushOut(W, u, { type: 'battle', to: v, h, X: X + lostX, win: false, lossA: lostX, lossD: 0, loot: 0, air: 1 });
        log(d, `Your air force shot down an airborne invasion of ${pname(h)} by ${me.name}.`, W); note(W, v, 'attack', `Your air force stopped an airborne invasion of ${pname(h)} by ${me.name}.`);
        news(W, u, `${d.name}'s air force shot down an airborne invasion of ${pname(h)} by ${me.name}.`); gainXP(W, u, 5); touch(W, u, v);
        result.sanctioned = sanctioned(me); return { msg: 'The airdrop was shot down.', battle: result }; } }
    // 2) land battle with air support
    const SUP = jointSupport(W, u, v), supStr = SUP.reduce((t, x) => t + x.str, 0), batK = batOf(W, d, h);
    const CO = coordF(W, u, v); if (CO.who.length) result.coord = { pct: Math.round((CO.f - 1) * 100), who: CO.who };
    const atk = ((X * (ARM ? AO.atk : 1) + AIR * 20) * atkMult(me) * routeMult(RCH, me) * (PARA ? PARAX.str : LND ? LANDX.str : 1) * (rogue(W, d) ? 1.15 : 1) * Math.sqrt(gapF(me, d)) * CO.f + supStr) * (.85 + rng() * .3), def = defense(W, h, u) * (.9 + rng() * .2); const win = atk > def, ra = def / (atk + def);
    if (SUP.length) { result.joint = []; for (const x of SUP) { const n = W.A[x.a], lt = Math.min(n.troops || 0, Math.round(x.X * ra * .6)), la = Math.min(n.air || 0, Math.round(x.air * ra * .3)); n.troops -= lt; n.air = (n.air || 0) - la; n.cd = n.cd || {}; n.cd.joint = W.now + tq(W, JOINT.cdMin * MIN); n.jcd = n.cd.joint; result.joint.push({ name: x.name, X: x.X, air: x.air, lost: lt, airLost: la });
      log(n, `Your forces joined ${me.name}'s assault on ${pname(h)}, ${d.name}: ${num(x.X)} troops sent, ${num(lt)} lost. ${win ? 'The province fell.' : 'The attack was repelled.'}`, W); note(W, x.a, 'war', `⚔ ${num(x.X)} of your troops joined ${me.name}'s assault on ${pname(h)} (${win ? 'won' : 'lost'}): ${num(lt)} lost.`); gainXP(W, x.a, win ? 10 : 3); touch(W, x.a); } }
    if (batK) result.bat = batK;
    const lossA = Math.min(X, Math.round(X * ra * .6 * (ARM ? AO.loss : 1))), lossD = Math.min(d.troops, Math.round(d.troops * .5 * (1 - ra) * .5 * (ARM ? AO.lossD : 1))); if (ARM) { const tl = Math.min(me.tanks || 0, Math.round(AO.tk * ra * ARMOR.tankLoss)); me.tanks = (me.tanks || 0) - tl; result.tanksLost = tl; }
    const airLostA = Math.min(AIR, Math.round(AIR * ra * .3)), airLostD = Math.min(d.air, Math.round(d.air * .5 * (1 - ra) * .3));
    me.troops -= lossA; me.air -= airLostA; d.troops = Math.max(0, d.troops - lossD); d.air -= airLostD; if (!d.ai && lossD > 0 && legendF(d, 'surv') > 0) { const back = Math.round(lossD * legendF(d, 'surv')); if (back > 0) d.lgq = [...(d.lgq || []), { t: W.now + tq(W, 6 * HOUR), n: back }].slice(-20); } // Legend perk: part of the defenders' losses regroup and come back later
    let loot = 0;
    const isCap = !!(W.OWN[h] && W.OWN[h].cap);
    const capFull = !mkVassal && !(d.ai && d.ai.boss) && !!landCapWhy(W, u, 1); // Dec 10: at the land limit, won land is freed instead of taken
    const sxLoot = f => { if (!d.sx) return; const h = d.sx.h = d.sx.h || {}; me.sx = me.sx || {}; me.sx.h = me.sx.h || {}; me.sx.cost = me.sx.cost || {}; for (const k of Object.keys(h)) { const q = (h[k] || 0) * f; if (!(q > 0)) continue; h[k] -= q; if (d.sx.dm && d.sx.dm[k]) d.sx.dm[k] *= 1 - f; me.sx.h[k] = (me.sx.h[k] || 0) + q; if (d.sx.cost && d.sx.cost[k]) { d.sx.cost[k] *= 1 - f; } result.sx = 1; } /* shorts are part of the portfolio too: the same share of each one changes hands */ for (const k of Object.keys(d.sx.sh || {})) { const q = d.sx.sh[k]; if (!q || !(q.u > 0)) continue; me.sx.sh = me.sx.sh || {}; const t = me.sx.sh[k] = me.sx.sh[k] || { u: 0, n: 0 }; t.u += q.u * f; t.n += q.n * f; q.u *= 1 - f; q.n *= 1 - f; result.sx = 1; } };
    if (win && isCap && mkVassal) { result.vassal = true; loot = Math.max(0, Math.round(d.cash * VASSAL.loot)); sxLoot(SX.loot); me.cash += loot; d.cash -= loot; endWar(W, u, v); for (const x of vassalsOf(W, v)) { delete W.A[x].overlord; delete W.A[x].vassalT; touch(W, x); } d.overlord = u; d.vassalT = W.now; delete d.lastStand; gainXP(W, u, 150);
      log(me, `${d.name} surrendered and is now your vassal: it pays you tribute every 10 minutes. You took ${money(loot)} from its treasury.`, W); log(d, `${me.name} took your capital. You are now its vassal and pay it tribute. You may declare independence after ${VASSAL.freeH} hours.`, W);
      note(W, v, 'attack', `👑 ${me.name} took your capital. You are now its vassal: you keep your land but pay tribute. You can declare independence in ${VASSAL.freeH} hours.`); news(W, u, `👑 ${d.name} has surrendered and become a vassal of ${me.name}.`); Object.assign(result, { win, atk: Math.round(atk), def: Math.round(def), lossA, lossD, loot, airLostA, airLostD, sanctioned: sanctioned(me) }); seasonWin(W, u, v); pushOut(W, u, { type: 'battle', to: v, h, X, win, lossA, lossD, loot, vassal: 1, sea: SEA ? 1 : 0, ocean: OCEAN ? 1 : 0, air: AIRB ? 1 : 0 }); touch(W, u, v); return { msg: `👑 ${d.name} surrendered and is now your vassal.`, battle: result }; }
    else if (win && isCap) { result.conquered = true; sxLoot(SX.loot); if (d.wonders && Object.keys(d.wonders).length) { me.wonders = { ...(me.wonders || {}), ...d.wonders }; news(W, u, `${me.name} seized ${Object.keys(d.wonders).map(k => 'the ' + WONDERS[k].n).join(' and ')} from ${d.name}.`); d.wonders = {}; } loot = Math.max(0, Math.round(d.cash * .25 * (ARM ? ARMOR.loot : 1))); me.cash += loot; for (const r in RES) me.res[r] = (me.res[r] || 0) + Math.floor((d.res[r] || 0) * .5 * (ARM ? ARMOR.loot : 1)); if (capFull) { result.freed = true; occMark(W, u, h); } else me.hexes[h] = W.now; me.lastStand = 0; gainXP(W, u, 150); }
    else if (win && capFull) { loot = Math.round(Math.max(0, Math.min(d.cash * .05 * (wwOn(W) ? WWX.loot : 1), X * 60 * (wwOn(W) ? WWX.loot : 1))) * (ARM ? ARMOR.loot : 1)); me.cash += loot; d.cash -= loot; delete d.hexes[h]; for (const k of ['dev', 'conq', 'spec', 'zone', 'unrest', 'outposts']) if (d[k] && d[k][h] != null) delete d[k][h]; W.OWN = computeOwn(W.A); result.freed = true; occMark(W, u, h); d.approval = clamp(d.approval - 4, 0, 100); d.stability = clamp(d.stability - 3, 0, 100); gainXP(W, u, 40);
      log(me, `Your forces drove ${d.name} out of ${pname(h)}. Your nation is at its land limit, so ${pname(h)} is now free land, occupied for ${OCC_H} hours: nobody can settle it until then.`, W); log(d, `${me.name} drove your forces out of ${pname(h)}. It is free land now, and nobody can settle it for ${OCC_H} hours.`, W); }
    else if (win) { const dl0 = devLvl(d, h); loot = Math.round(Math.max(0, Math.min(d.cash * .05 * (wwOn(W) ? WWX.loot : 1), X * 60 * (wwOn(W) ? WWX.loot : 1))) * (ARM ? ARMOR.loot : 1)); me.cash += loot; d.cash -= loot; delete d.hexes[h]; xferDev(W, v, u, h, ARM ? ARMOR.drop : 0); result.dev = { from: dl0, to: Math.max(0, dl0 - (ARM ? ARMOR.drop : 0)) }; me.hexes[h] = W.now; me.lastStand = 0; W.OWN[h] = { u, ts: W.now }; d.approval = clamp(d.approval - 4, 0, 100); d.stability = clamp(d.stability - 3, 0, 100); gainXP(W, u, 40);
      if (W.cfg.conquest && Object.keys(d.hexes).length === 1 && !d.lastStand) { d.lastStand = W.now; log(d, `Only your capital remains. In ${W.cfg.lastStandH ?? 24} hours it can be besieged — make peace, rally allies, fortify, or retake land.`, W); note(W, v, 'attack', `LAST STAND: ${d.name} has only its capital left. Enemies can besiege it in ${W.cfg.lastStandH ?? 24} hours.`); news(W, v, `${d.name} has lost all but its capital and is making a last stand.`); } }
    else gainXP(W, u, 5);
    Object.assign(result, { win, atk: Math.round(atk), def: Math.round(def), lossA, lossD, loot, airLostA, airLostD, sanctioned: sanctioned(me) }); if (win) seasonWin(W, u, v); if (wwOn(W)) { wwXP(W, u, win ? 40 : 5); result.ww = 1; }
    // generals: victories can produce a new general and promote the commander; defeats can cost a general's life
    const ag = bestGen(me, 'attack');
    if (win) { if (ag) { ag.wins++; if (ag.wins % 3 === 0 && ag.stars < 5) { ag.stars++; result.genUp = ag.name; } } if (rng() < .25) { const g = newGeneral(W, u, rng); if (g) { result.newGen = g; log(me, `${g.name} distinguished themselves in battle and was appointed ${GEN_TYPES[g.type].n}.`, W); note(W, u, 'rank', `New general: ${g.name}, ${GEN_TYPES[g.type].n}.`); } }
      const dg = bestGen(d, 'defense'); if (dg && rng() < .15) { d.gens = d.gens.filter(x => x !== dg); log(d, `${dg.name}, your defense commander, was killed defending ${pname(h)}.`, W); note(W, v, 'attack', `General ${dg.name} was killed defending ${pname(h)}.`); } }
    else if (ag && rng() < .2) { me.gens = me.gens.filter(x => x !== ag); result.genLost = ag.name; log(me, `${ag.name}, your field marshal, was killed in the failed attack on ${pname(h)}.`, W); news(W, u, `General ${ag.name} of ${me.name} fell in battle at ${pname(h)}.`); }
    // newly conquered land may rebel unless it is garrisoned
    if (win && !isCap && !result.freed) { me.conq = me.conq || {}; me.conq[h] = { t: W.now, from: v }; }
    if (win && PARA && !isCap) { const until = W.now + tq(W, PARAX.holdH * HOUR); me.para = { ...(me.para || {}), [h]: { until, from: v } }; result.para = until; note(W, u, 'war', `🪂 Your paratroopers hold ${pname(h)}. Link up with them within ${PARAX.holdH} hours (take a province next to it, or build an outpost there) or they pull out.`); }
    for (const a of allies(W, v)) if (a !== u) note(W, a, 'war', `${me.name} ${win ? 'captured' : 'attacked'} ${pname(h)} from your ally ${d.name}.`);
    aggrHit(W, u, v, 'battle'); pushOut(W, u, { type: 'battle', to: v, h, X, win, lossA, lossD, loot, sea: SEA ? 1 : 0, ocean: OCEAN ? 1 : 0, air: AIRB ? 1 : 0, armor: ARM ? 1 : 0 });
    if (result.conquered) {
      const days = Math.max(0, (W.now - (d.created || W.now)) / 864e5);
      news(W, u, `${me.name} has conquered ${d.name}. ${d.name} has fallen after ${days < 1 ? 'less than a day' : Math.floor(days) + ' day' + (Math.floor(days) === 1 ? '' : 's')}.`);
      log(me, `You conquered ${d.name}, ${result.freed ? `freeing ${pname(h)} (you are at your land limit)` : `seizing ${pname(h)}`}, ${money(loot)} and half its stockpiles.`, W);
      let deadHand = null;
      if (d.nuke && me.cap != null && P[me.cap]) { // ☢ dead hand: the fallen nation's last nuclear missile fires at the conqueror's capital
        if (domeOn(W, me, me.cap) && rng() < domeNuke(me)) { interceptNuke(W, v, u, me.cap, true); deadHand = 'stopped'; }
        else { detonate(W, v, u, me.cap, true); deadHand = 'hit'; }
        news(W, u, deadHand === 'hit' ? `☢ DEAD HAND — as ${d.name} fell, its last nuclear missile struck ${me.name}'s capital ${pname(me.cap)}.` : `☢ DEAD HAND — as ${d.name} fell, it fired its last nuclear missile at ${me.name}, but ${me.name}'s Golden Dome shot it down.`);
        note(W, u, 'attack', deadHand === 'hit' ? `☢ Dead hand! As ${d.name} fell, its last nuclear missile struck your capital.` : `🛡 Dead hand! As ${d.name} fell, it fired its last nuclear missile at you. Your Golden Dome shot it down.`);
        result.deadHand = deadHand;
      }
      fallNation(W, v, { by: u, byName: me.name, h, days, peakRank: rankName(d), xp: d.xp, name: d.name, color: d.color, deadHand });
      touch(W, u); return { msg: deadHand === 'hit' ? `Conquest — but ${d.name}'s last nuclear missile struck your capital.` : deadHand === 'stopped' ? `Conquest — ${d.name}'s last nuclear missile was shot down by your Golden Dome.` : 'Conquest.', battle: result };
    }
    const how = PARA ? 'a paratrooper drop on' : LND ? 'a naval landing on' : AIRB ? 'an airborne invasion of' : OCEAN ? 'an overseas invasion of' : rt === 'sea' ? 'an amphibious assault on' : MARCH ? 'a long-range offensive against' : 'an invasion of';
    if (win && result.freed) { note(W, v, 'attack', `${me.name} drove you out of ${pname(h)}. It is free land now, and nobody can settle it for ${OCC_H} hours.`); news(W, u, `${me.name} drove ${d.name} out of ${pname(h)}, which is now free land (occupied for ${OCC_H} hours).`); touch(W, u, v); return { msg: `Victory. ${pname(h)} is free land: you are at your land limit. Nobody can settle it for ${OCC_H} hours.`, battle: result }; }
    log(d, win ? `${me.name} captured ${pname(h)} in ${how.replace('an ', '')}. Losses: ${num(lossD)} troops${loot ? ', ' + money(loot) : ''}.` : `Your forces repelled ${how} ${pname(h)} by ${me.name}. Losses: ${num(lossD)} troops.`, W);
    note(W, v, 'attack', win ? `${me.name} captured ${pname(h)}!` : `You repelled ${how} ${pname(h)} by ${me.name}.`);
    news(W, u, win ? `${PARA ? '🪂 ' : LND ? '⚓ ' : ''}${me.name} captured ${pname(h)} from ${d.name}${PARA ? ' with a paratrooper drop' : LND ? ' in a naval landing' : AIRB ? ' in an airborne invasion' : OCEAN ? ' in an overseas invasion' : rt === 'sea' ? ' in an amphibious assault' : ''}.` : `${d.name} repelled ${how} ${pname(h)} by ${me.name}.`);
    touch(W, u, v);
    return { msg: win ? 'Victory.' : 'Defeat.', battle: result };
  }

  // air and missile strikes: damage without invading
  function canStrike(W, u, v, noRearm) {
    const me = W.A[u], n = W.A[v]; if (!me) return 'Found a nation first.'; if (!n || v === u) return 'Unknown nation.';
    if ((n.wgz || 0) > W.now) return `${n.name} is away at war games and cannot be touched until they end.`;
    if (n.overlord === u || me.overlord === v) return n.overlord === u ? `${n.name} is your vassal.` : `You are ${n.name}'s vassal.`;
    if (!W.cfg.war) return 'Warfare is currently disabled by the administrators.';
    if (rankOf(me.xp) < 2) return 'You must reach the rank of Mayor to wage war.';
    if (!atWar(W, u, v)) return `You are not at war with ${n.name}. Declare war first.`;
    { const cf = ceasefireMsg(W, me, n); if (cf) return cf; }
    const mob = tq(W, W.m.mobilize * MIN); if (W.now - warSince(W, u, v) < mob) return `Forces are mobilizing — ready in ${fmtT(mob - (W.now - warSince(W, u, v)))}.`;
    const theyHitMe = hitRecently(W, u, v);
    if (!n.ai && n.vac > W.now) return `${n.name} is on vacation until ${new Date(n.vac).toUTCString().slice(5, 16)}.`;
    if (!n.ai && n.idle) return `${n.name}’s leader has been away for over a week, so its land is going back to unclaimed land. It cannot be attacked.`; // Dec 12 (owner): inactive land goes back to the wild, not to attackers
    if (!theyHitMe && !n.ai && !n.protOff && W.now - n.created < W.cfg.protectH * HOUR && !(n.out || []).some(e => e.type === 'battle')) return `${n.name} is under new-nation protection.`;
    if (shieldOn(W, n)) return `${n.name} is rebuilding under international protection for another ${fmtT(n.shield - W.now)}.`;
    if (!noRearm && left(W, me, 'strike')) return `Your strike forces are rearming: ${fmtT(left(W, me, 'strike'))}.`;
    return null;
  }
  const MISSILE = { tech: 25, cash: 4e5, steel: 40, oil: 40, mun: 10 };
  // missiles per strike: 5 at tech 15, +1 for every 2 tech levels above that, +1 each at Senator, President and Emperor (up to 10), then +1 for every 4 provinces (up to 10 more)
  const maxMissiles = n => { if (!n || (n.tech || 0) < MISSILE.tech) return 0; const r = rankOf(n.xp); return Math.min(10, 5 + Math.floor(((n.tech || 0) - MISSILE.tech) / 2) + (r >= 4 ? 1 : 0) + (r >= 6 ? 1 : 0) + (r >= 8 ? 1 : 0)) + Math.min(10, Math.floor(hexN(n) / 4)); };
  // aim: the province the player clicked. Used when it belongs to the target (and, for weapons that need a coast, is coastal); otherwise the old automatic choice
  const aimAt = (W, v, aim, hs) => { const a = Number(aim); return aim != null && aim !== '' && Number.isInteger(a) && owner(W, a) === v && (!hs || hs.includes(a)) ? a : null; };
  function strike(W, u, v, kind, target, count, rng, aim) { dropShield(W.A[u]);
    const why = canStrike(W, u, v); if (why) fail(why);
    const me = W.A[u], d = W.A[v]; if (!['stock', 'infra', 'mil'].includes(target)) fail('Choose a target.');
    count = Math.floor(Number(count)); let P = 0, lost = 0, hits = 0, icept = 0; const hs0 = hexesOf(W, v), hh = aimAt(W, v, aim, hs0) ?? batPick(W, v, hs0) ?? (hs0.length ? hs0[Math.floor(rng() * hs0.length)] : d.cap); // where the strike lands (chosen first: the Golden Dome only covers provinces near the capital)
    if (kind === 'air') {
      if (!(count >= 5) || count > (me.air || 0)) fail(`Send between 5 and ${num(me.air || 0)} aircraft.`);
      if (me.res.oil < count * 3) fail(`Needs ${num(count * 3)} oil.`);
      me.res.oil -= count * 3; const icp = (d.air || 0) / ((d.air || 0) + count + 1);
      const cs = csgOn(W, u, v); lost = Math.min(count, Math.round((count * icp * .6 + count * .03) * (cs ? CSG.lost : 1))); me.air -= lost; P = (count - lost) * techF(me) * gapF(me, d) * cdF(d) * (cs ? CSG.air : 1);
    } else if (kind === 'missile') {
      if ((me.tech || 0) < MISSILE.tech) fail(`Missiles require tech level ${MISSILE.tech}.`);
      const mx = maxMissiles(me); if (!(count >= 1) || count > mx) fail(`Launch between 1 and ${mx} missiles.`);
      const c = { cash: gp(W, me, LISTED.missile, GDPPX.missile) * count, steel: MISSILE.steel * count, oil: MISSILE.oil * count, mun: MISSILE.mun * count };
      if (me.cash < c.cash || me.res.steel < c.steel || me.res.oil < c.oil || (me.res.mun || 0) < c.mun) fail(`${count} missile${count > 1 ? 's need' : ' needs'} ${money(c.cash)}, ${num(c.steel)} steel, ${num(c.oil)} oil and ${num(c.mun)} munitions${(me.res.mun || 0) < c.mun ? ` (you have ${num(Math.floor(me.res.mun || 0))} munitions; make more on the Military page)` : ''}.`);
      me.cash -= c.cash; me.res.steel -= c.steel; me.res.oil -= c.oil; me.res.mun -= c.mun;
      // a far more advanced target's air defences shoot down more of the missiles, and the ones that land do less (together: the tech gap factor)
      const g = gapF(me, d), hp = clamp(.85 - soft(d.fort, 8) * .04, .4, .9) * Math.min(1, Math.sqrt(g)), dm = domeOn(W, d, hh); for (let i = 0; i < count; i++) { if (dm && rng() < domeMis(d)) { icept++; continue; } if (rng() < hp) hits++; } P = hits * 12 * techF(me) * (g < 1 ? Math.sqrt(g) : g) * cdF(d);
    } else fail('Unknown strike.');
    const CO = coordF(W, u, v); P *= CO.f; if (CO.who.length) jointNews(W, u, v, CO);
    const dmg = {};
    if (target === 'stock') { const f = Math.min(.3, P * .004) * storeKeep(d); for (const r in RES) { dmg[r] = Math.floor((d.res[r] || 0) * f); d.res[r] -= dmg[r]; } }
    else if (target === 'infra') { const lv = P >= 40 ? 2 : P >= 15 ? 1 : 0; dmg.infra = Math.min(d.infra || 0, lv); d.infra -= dmg.infra; dmg.gdp = Math.min(.05, P * .0008); d.gdp = (d.gdp || 0) * (1 - dmg.gdp); }
    else { dmg.troops = Math.min(Math.floor((d.troops || 0) * .15), Math.round(P * 25)); d.troops -= dmg.troops; dmg.ships = Math.min(d.ships || 0, Math.floor(P / 15)); d.ships -= dmg.ships; dmg.air = Math.min(d.air || 0, Math.floor(P / 20)); d.air -= dmg.air; }
    me.cd.strike = W.now + tq(W, 30 * MIN); me.aggr = addAggr(W, me, v, rogue(W, d) ? 0 : defending(W, u, v) ? 0 : Math.round((hitRecently(W, u, v) ? 3 : 8 * (measure(W, d, 'guarantee') ? 2 : 1)) * aggrScale(W, v))); rogueCheck(W, u); me.approval = clamp(me.approval - (me.gov === 'dem' ? 4 : 2), 0, 100);
    const what = target === 'stock' ? 'stockpiles' : target === 'infra' ? 'infrastructure' : 'military';
    const sum = target === 'stock' ? (Object.entries(dmg).filter(([, x]) => x > 0).map(([r, x]) => `${num(x)} ${rName(r)}`).join(', ') || 'almost nothing') + ' destroyed'
      : target === 'infra' ? (dmg.infra ? `infrastructure −${dmg.infra} level${dmg.infra > 1 ? 's' : ''}` : 'no infrastructure destroyed') + `, GDP −${(dmg.gdp * 100).toFixed(1)}%`
      : `${num(dmg.troops)} troops killed${dmg.ships ? `, ${num(dmg.ships)} warships sunk` : ''}${dmg.air ? `, ${num(dmg.air)} aircraft destroyed` : ''}`;
    const how = kind === 'air' ? `air strike (${num(count)} aircraft${lost ? `, ${lost} shot down` : ''})` : `missile strike (${hits} of ${count} hit)`;
    log(me, `Your ${how} on ${d.name}'s ${what}: ${sum}.`, W); log(d, `${me.name} launched a ${how.replace(/ \(.*/, '')} on your ${what}: ${sum}.`, W);
    note(W, v, 'attack', `${me.name} hit your ${what} with a ${kind === 'air' ? 'air' : 'missile'} strike.`); news(W, u, `${me.name} launched ${kind === 'air' ? 'air strikes' : 'missiles'} against ${d.name}.`);
    for (const a of allies(W, v)) if (a !== u) note(W, a, 'war', `${me.name} launched a ${kind === 'air' ? 'air' : 'missile'} strike on your ally ${d.name}.`);
    gainXP(W, u, 10); wwXP(W, u, 10); touch(W, u, v);
    // what everyone sees on the globe: the flight from the attacker's capital to one of the target's provinces
    aggrHit(W, u, v, kind === 'air' ? 'air strike' : 'missile strike');
    { const bk = hits > 0 ? batter(W, v, hh) : 0; (W.strikeFx = W.strikeFx || []).push({ id: rid(), by: u, byName: me.name, to: v, toName: d.name, from: me.cap, h: hh, place: pname(hh), kind, n: count, lost, hits, icept, target, bat: bk, scr: kind === 'air' ? scrN(d) : 0, t: W.now }); if (bk) note(W, v, 'attack', `💥 ${pname(hh)} is battered by ${me.name}'s strike: its defense is down ${Math.round(bk * BATTER.per * 100)}% for ${BATTER.h} hours.`); }
    if (icept) { note(W, v, 'attack', `🛡 Your Golden Dome shot down ${icept} of ${count} missile${count > 1 ? 's' : ''} fired by ${me.name}.`); }
    return { msg: `Strike complete — ${sum}.${icept ? ` Their Golden Dome shot down ${icept} of your ${count} missiles.` : ''}${CO.who.length ? ` Coordinated with ${CO.who.join(', ')}: +${Math.round((CO.f - 1) * 100)}%.` : ''}`, strike: { kind, target, count, lost, hits, icept, dmg, sum, h: hh } };
  }
  // DIRTY BOMB: a missile with radioactive material. Cheaper and far weaker than a nuke, but it leaves a radioactive cloud over one province for 24 hours.
  function canDirty(W, u, v) {
    const why = canStrike(W, u, v); if (why) return why; const me = W.A[u];
    if (W.m.nonukes) return 'A World Council nuclear weapons ban is in force: no dirty bombs until it expires.';
    if ((me.tech || 0) < DIRTY.tech) return `A dirty bomb requires tech level ${DIRTY.tech}.`;
    if (!W.cfg.nukeTest && rankOf(me.xp) < DIRTY.rank) return `A dirty bomb requires the rank of ${RANKS[DIRTY.rank][1]}.`;
    if (left(W, me, 'dirty') && !W.cfg.nukeTest) return `Your next dirty bomb will be ready in ${fmtT(left(W, me, 'dirty'))}.`;
    if (me.cash < dirtyCost(W, u) || (me.res.steel || 0) < DIRTY.steel || (me.res.oil || 0) < DIRTY.oil || (me.res.goods || 0) < DIRTY.goods || (me.res.mun || 0) < DIRTY.mun) return `A dirty bomb costs ${money(dirtyCost(W, u))}, ${num(DIRTY.steel)} steel, ${num(DIRTY.oil)} oil, ${num(DIRTY.goods)} goods and ${num(DIRTY.mun)} munitions.`;
    return null;
  }
  function dirtyBomb(W, u, v, rng) {
    const why = canDirty(W, u, v); if (why) fail(why); const me = W.A[u], d = W.A[v];
    me.cash -= dirtyCost(W, u); me.res.steel -= DIRTY.steel; me.res.oil -= DIRTY.oil; me.res.goods -= DIRTY.goods; me.res.mun -= DIRTY.mun; const g = gapF(me, d) * cdF(d);
    me.cd.dirty = W.now + tq(W, DIRTY.cdH * HOUR); me.cd.strike = W.now + tq(W, 30 * MIN);
    const hs = hexesOf(W, v), h = hs.length ? hs[Math.floor(rng() * hs.length)] : d.cap, icept = domeOn(W, d, h) && rng() < domeMis(d) ? 1 : 0, dmg = {};
    if (!icept) {
      dmg.troops = Math.floor((d.troops || 0) * .06 * g); d.troops -= dmg.troops; dmg.pop = popHit(W, v, h, .02 * g); dmg.food = Math.floor((d.res.food || 0) * .1 * g); d.res.food -= dmg.food;
      d.gdp = (d.gdp || 0) * .97; d.approval = clamp(d.approval - 5, 0, 100); d.stability = clamp(d.stability - 6, 0, 100);
      d.rad = { h, t: W.now, until: W.now + tq(W, DIRTY.h * HOUR), by: u };
      d.rads = (d.rads || []).filter(r => r.until > W.now && r.h !== h); d.rads.push({ h, t: W.now, until: W.now + tq(W, DIRTY.h * HOUR), by: u }); d.rads = d.rads.slice(-RAD_MAX); // clouds stack, one per province
    }
    const def = defending(W, u, v); me.aggr = addAggr(W, me, v, rogue(W, d) || def ? 0 : Math.round(DIRTY.aggr * aggrScale(W, v))); if (!d.ai && !def && !rogue(W, d)) me.dirtyAt = W.now;
    rogueCheck(W, u); me.approval = clamp(me.approval - 5, 0, 100);
    const place = pname(h), sum = icept ? `${d.name}'s Golden Dome shot it down` : `${num(dmg.troops)} troops and ${num(dmg.pop)} people lost, ${num(dmg.food)} food contaminated, and a radioactive cloud will hang over ${place} for ${DIRTY.h} hours`;
    log(me, `Your dirty bomb on ${place}, ${d.name}: ${sum}.`, W); log(d, icept ? `🛡 Your Golden Dome shot down a dirty bomb fired by ${me.name}.` : `☢ ${me.name} detonated a dirty bomb over ${place}: ${sum}.`, W);
    note(W, v, 'attack', icept ? `🛡 Your Golden Dome shot down a dirty bomb fired by ${me.name}.` : `☢ ${me.name} detonated a dirty bomb over ${place}. A radioactive cloud hangs over the province for ${DIRTY.h} hours.`);
    news(W, u, icept ? `☢ ${me.name} fired a dirty bomb at ${d.name}, but it was shot down by the Golden Dome.` : `☢ ${me.name} detonated a dirty bomb over ${place}, ${d.name}. A radioactive cloud hangs over the province.`);
    for (const a of allies(W, v)) if (a !== u) note(W, a, 'war', `☢ ${me.name} used a dirty bomb on your ally ${d.name}.`);
    gainXP(W, u, 10); touch(W, u, v); aggrHit(W, u, v, 'dirty bomb');
    (W.strikeFx = W.strikeFx || []).push({ id: rid(), by: u, byName: me.name, to: v, toName: d.name, from: me.cap, h, place, kind: 'missile', dirty: 1, n: 1, lost: 0, hits: icept ? 0 : 1, icept, target: 'dirty', t: W.now });
    return { msg: icept ? `Their Golden Dome shot down your dirty bomb.` : `Dirty bomb detonated over ${place}: ${sum}.`, dirty: { h, icept, dmg } };
  }
  // HEAVY WEAPONS: ballistic missiles, naval bombardment, cyber attacks and EMP strikes. Each has its own cooldown, separate from air and missile strikes.
  const coastOf = (W, u) => hexesOf(W, u).filter(isCoastal);
  function canHeavy(W, u, v, k) {
    const H = has(HEAVY, k) ? HEAVY[k] : null; if (!H) return 'Unknown weapon.'; const why = canStrike(W, u, v, true); if (why) return why; const me = W.A[u], d = W.A[v];
    if ((me.tech || 0) < H.tech) return `${H.n} requires tech level ${H.tech}.`;
    if (rankOf(me.xp) < H.rank) return `${H.n} requires the rank of ${RANKS[H.rank][1]}.`;
    if (left(W, me, 'hv_' + k)) return `Your next ${hvN(H)} is ready in ${fmtT(left(W, me, 'hv_' + k))}.`;
    if ((H.mun || 0) > (me.res.mun || 0)) return `${H.n} needs ${num(H.mun)} munitions (you have ${num(Math.floor(me.res.mun || 0))}). Make more on the Military page or buy them on the market.`;
    if (k === 'blockade') { if (!coastOf(W, u).length) return 'You need a coastal province to send a fleet from.'; if (!coastOf(W, v).length) return `${d.name} has no coast to blockade.`; if ((me.ships || 0) < H.ships) return `A blockade needs at least ${num(H.ships)} warships (you have ${me.ships || 0}).`; if ((me.res.oil || 0) < H.oilPer * me.ships) return `Needs ${num(H.oilPer * me.ships)} oil (${H.oilPer} per warship).`; return null; }
    if (H.pu && !(((me.pu || {})[H.pu] || 0) > 0)) return `${H.n} needs a ${PUNITS[H.pu].n}. Commission one under Prestige units on the Military page.`;
    if ((k === 'subsalvo' || k === 'carrier') && !coastOf(W, v).length) return `${d.name} has no coast to reach from the sea.`;
    if (k === 'carrier' && !coastOf(W, u).length) return 'Your carriers need a coastal province to sail from.';
    if (k === 'carpet') { if ((me.air || 0) < H.air) return `Carpet bombing needs at least ${num(H.air)} aircraft (you have ${me.air || 0}).`; if ((me.res.oil || 0) < H.oilPer * Math.min(me.air, 200)) return `Needs ${num(H.oilPer * Math.min(me.air, 200))} oil to fuel the bombers.`; }
    if (k === 'sub') { if (!coastOf(W, u).length) return 'You need a coastal province to send submarines from.'; if (!coastOf(W, v).length) return `${d.name} has no coast.`; if ((me.ships || 0) < H.ships) return `A submarine strike needs at least ${num(H.ships)} warships (you have ${me.ships || 0}).`; if (!(d.ships > 0)) return `${d.name} has no warships to sink.`; }
    if (k === 'bombard') { if (!coastOf(W, u).length) return 'You need a coastal province to bombard from.'; if (!coastOf(W, v).length) return `${d.name} has no coast to bombard.`; if ((me.ships || 0) < H.ships) return `A bombardment needs at least ${num(H.ships)} warships (you have ${me.ships || 0}).`; if ((me.res.oil || 0) < H.oilPer * me.ships) return `Needs ${num(H.oilPer * me.ships)} oil (${H.oilPer} per warship).`; return null; }
    const c = heavyCost(k, W, me); if (me.cash < (c.cash || 0) || (me.res.steel || 0) < (c.steel || 0) || (me.res.oil || 0) < (c.oil || 0) || (me.res.goods || 0) < (c.goods || 0)) return `${H.n} costs ${heavyCostTxt(k)}.`;
    return null;
  }
  const heavyCost = (k, W, n) => { const H = HEAVY[k], c0 = LISTED.heavy[k] || 0; return { cash: c0 ? gp(W, n, c0, GDPPX[k]) : 0, steel: H.steel || 0, oil: H.oil || 0, goods: H.goods || 0 }; };
  const heavyCostTxt = (k, W, n) => { const c = heavyCost(k, W, n); return [c.cash ? money(c.cash) : '', c.steel ? `${num(c.steel)} steel` : '', c.oil ? `${num(c.oil)} oil` : '', c.goods ? `${num(c.goods)} goods` : ''].filter(Boolean).join(', ') || (k === 'carpet' ? 'oil for the bombers' : 'oil for the fleet'); };
  // a weapon's effects against this target: the tech gap shrinks (or grows) every loss it causes
  const hvScale = (H, g) => { if (g === 1) return H; const o = { ...H }; for (const x of ['pop', 'troops', 'air', 'steal', 'res', 'sink', 'st']) if (typeof o[x] === 'number') o[x] = o[x] * g; if (o.stealMax) o.stealMax = o.stealMax * Math.min(1, g); if (o.tax) o.tax = 1 - (1 - o.tax) * g; if (o.research) o.research = 1 + (o.research - 1) * g; if (o.gdp) o.gdp = o.gdp < .5 ? o.gdp * g : 1 - (1 - o.gdp) * g; o.g = g; return o; };
  const penalty = (W, n, b, h) => { const o = { t: W.now, until: W.now + tq(W, h * HOUR), src: 'attack' }; for (const x of BOOST_KEYS) if (b[x] != null) o[x] = b[x]; bEndKeep(n, W.now); n.boosts = (n.boosts || []).filter(q => q.until > W.now && !BOOST_KEYS.some(x => q[x] != null && o[x] != null)); n.boosts.push(o); n.boosts = n.boosts.slice(-8); };
  // 'an artillery barrage', 'an EMP strike', 'a hypersonic missile'
  const hvN = H => /^[A-Z]{2}/.test(H.n) ? H.n : H.n[0].toLowerCase() + H.n.slice(1);
  const hvA = H => { const nm = hvN(H); return (/^[aeiou]/i.test(nm) ? 'an ' : 'a ') + nm; };
  function heavy(W, u, v, k, rng, aim, opt) {
    const why = canHeavy(W, u, v, k); if (why) fail(why); const cm = k === 'cyber' ? (CYBER.modes.includes(opt) ? opt : 'net') : null;
    if (cm === 'shield' && !(W.A[v].dome && W.A[v].dome.ready <= W.now)) fail(`${W.A[v].name} has no missile shield to hack.`);
    if (cm && cm !== 'net' && cyberOn(W, W.A[v], cm)) fail(`Their ${cm === 'shield' ? 'missile shield' : cm === 'routes' ? 'trade routes are' : 'market is'}${cm === 'shield' ? ' is' : ''} already offline.`);
    dropShield(W.A[u]); const CO = coordF(W, u, v), me = W.A[u], d = W.A[v], R = rng || Math.random, G = gapF(me, d) * (['cyber', 'blockade', 'raid', 'sub', 'emp'].includes(k) ? 1 : cdF(d)), H = hvScale(HEAVY[k], G * CO.f); /* Dec 6: joint operations: allies who hit the same nation in the last 30 minutes make heavy weapons stronger too */
    me.res.mun = (me.res.mun || 0) - (H.mun || 0);
    // whole levels (infrastructure, development) are lost with a chance that shrinks with the tech gap
    const lv = x => { const y = x * Math.min(1, G); return Math.floor(y) + (R() < y - Math.floor(y) ? 1 : 0); };
    if (k !== 'bombard' && k !== 'blockade' && k !== 'carpet') { const c = heavyCost(k, W, me); me.cash -= c.cash; me.res.steel -= c.steel; me.res.oil -= c.oil; me.res.goods -= c.goods; }
    me.cd['hv_' + k] = W.now + tq(W, H.cdH * HOUR);
    const hs = k === 'bombard' || k === 'blockade' || k === 'subsalvo' || k === 'carrier' ? coastOf(W, v) : hexesOf(W, v), h0 = hs.length ? hs[Math.floor(R() * hs.length)] : d.cap, h = k === 'orbital' || k === 'bunker' ? d.cap : (aimAt(W, v, aim, hs) ?? ((BATTER.kinds.includes(k) && batPick(W, v, hs)) || (k === 'raid' || k === 'cruise' ? (hexesOf(W, v).filter(x => devLvl(d, x) > 0).sort((a, b) => devLvl(d, b) - devLvl(d, a))[0] ?? h0) : h0))), place = pname(h), dmg = {};
    let sum = '', icept = 0, traced = true, fxKind = 'missile', from = me.cap, lost = 0, fxH = h, fxN = 0, scr = 0, ftrDown = false;
    const nearOwn = list => list.length ? list.slice().sort((a, b) => kmBetween(+a, +fxH) - kmBetween(+b, +fxH))[0] : me.cap;
    if (k === 'ballistic') {
      icept = domeOn(W, d, h) && R() < domeMis(d) * H.domeX ? 1 : 0;
      if (!icept) { dmg.pop = popHit(W, v, h, H.pop); dmg.troops = Math.floor((d.troops || 0) * H.troops); d.troops -= dmg.troops; dmg.infra = Math.min(d.infra || 0, lv(H.infra)); d.infra -= dmg.infra; d.gdp = (d.gdp || 0) * (1 - H.gdp); d.stability = clamp(d.stability - H.st, 0, 100); d.approval = clamp(d.approval - 4, 0, 100); }
      sum = icept ? `${d.name}'s Golden Dome shot it down` : `${num(dmg.pop)} people and ${num(dmg.troops)} troops killed${dmg.infra ? ', infrastructure −1' : ''}, GDP −${Math.round(H.gdp * 100)}%`;
    } else if (k === 'bombard') {
      const S = me.ships, E = d.ships || 0; me.res.oil -= H.oilPer * S; lost = Math.min(S, Math.round(S * (E / (E + S + 1)) * .3 + S * .02)); me.ships -= lost;
      const Pw = (S - lost) * techF(me) * G; dmg.troops = Math.min(Math.floor((d.troops || 0) * .15), Math.round(Pw * 15)); d.troops -= dmg.troops; dmg.ships = Math.min(d.ships || 0, Math.floor(Pw / 12)); d.ships -= dmg.ships;
      dmg.infra = Pw >= 60 ? Math.min(d.infra || 0, 1) : 0; d.infra -= dmg.infra; dmg.gdp = Math.min(.04, Pw * .0005); d.gdp = (d.gdp || 0) * (1 - dmg.gdp);
      const mc = coastOf(W, u); from = mc.length ? mc.sort((a, b) => kmBetween(+a, +h) - kmBetween(+b, +h))[0] : me.cap;
      sum = `${num(dmg.troops)} troops killed${dmg.ships ? `, ${num(dmg.ships)} warships sunk` : ''}${dmg.infra ? ', infrastructure −1' : ''}, GDP −${(dmg.gdp * 100).toFixed(1)}%${lost ? ` (you lost ${lost} warship${lost > 1 ? 's' : ''})` : ''}`;
    } else if (k === 'cyber') {
      traced = R() < H.trace; fxKind = null;
      if (cm === 'net') { penalty(W, d, { tax: H.tax, research: H.research }, H.h); d.stability = clamp(d.stability - 3, 0, 100);
        sum = `tax revenue −${Math.round((1 - H.tax) * 100)}% and research costs +${Math.round((H.research - 1) * 100)}% for ${H.h} hours`; }
      else { const ok = cm !== 'shield' || R() < (CYBER.shieldP[domeLvl(d) - 1] ?? .5), mins = CYBER.min;
        if (ok) { d.cyb = { ...(d.cyb || {}), [cm]: W.now + tq(W, mins * MIN), t: W.now, k: cm }; d.stability = clamp(d.stability - 2, 0, 100); }
        sum = !ok ? `their level ${domeLvl(d)} Golden Dome's firewall held: the shield stays up` : cm === 'market' ? `their world market access is offline for ${mins} minutes` : cm === 'routes' ? `their trade routes are down and pay no one for ${mins} minutes` : `their Golden Dome is offline for ${mins} minutes`; dmg.cyb = ok ? cm : 0; }
    } else if (k === 'hypersonic' || k === 'orbital') {
      dmg.pop = popHit(W, v, h, H.pop); dmg.troops = Math.floor((d.troops || 0) * H.troops); d.troops -= dmg.troops; dmg.infra = Math.min(d.infra || 0, lv(H.infra)); d.infra -= dmg.infra; d.gdp = (d.gdp || 0) * (1 - H.gdp); d.stability = clamp(d.stability - H.st, 0, 100); d.approval = clamp(d.approval - 5, 0, 100);
      if (k === 'orbital' && devLvl(d, h) > 0 && lv(1)) { d.dev[h]--; dmg.dev = 1; } if (k === 'orbital') from = h;
      sum = `${num(dmg.pop)} people and ${num(dmg.troops)} troops killed${dmg.infra ? `, infrastructure −${dmg.infra}` : ''}${dmg.dev ? `, ${place} lost a development level` : ''}, GDP −${Math.round(H.gdp * 100)}%. No shield could stop it`;
    } else if (k === 'drones') {
      scr = scrN(d); const lostP = Math.min(.6, (d.air || 0) / ((d.air || 0) + 200 + (me.air || 0) * .5)); /* your own air force escorts the swarm, and at least 40% always gets through */ lost = Math.round(100 * lostP); dmg.troops = Math.floor((d.troops || 0) * H.troops * (1 - lostP)); d.troops -= dmg.troops; dmg.air = Math.floor((d.air || 0) * H.air * (1 - lostP)); d.air -= dmg.air;
      sum = `${num(dmg.troops)} troops${dmg.air ? ` and ${num(dmg.air)} aircraft` : ''} destroyed${lost ? ` (their air force shot down ${lost}% of the swarm)` : ''}`; lost = 0;
    } else if (k === 'blockade') {
      const S = me.ships, E = d.ships || 0; me.res.oil -= H.oilPer * S; lost = Math.min(S, Math.round(S * (E / (E + S + 1)) * .2)); me.ships -= lost; penalty(W, d, { tax: H.tax, gdp: H.gdp }, H.h); d.blockade = W.now + tq(W, H.h * HOUR); d.blockH = h;
      sum = `their tax revenue −${Math.round((1 - H.tax) * 100)}% and GDP −${Math.round((1 - H.gdp) * 100)}% for ${H.h} hours, and their market trade is cut off${lost ? ` (you lost ${lost} warship${lost > 1 ? 's' : ''})` : ''}`; fxKind = 'sea'; from = nearOwn(coastOf(W, u)); fxN = 6;
    } else if (k === 'raid') {
      const p = clamp(.75 - (d.fort || 0) * .03 - (d.spies || 0) * .005 + ((me.tech || 0) - (d.tech || 0)) * .01, .3, .85);
      if (R() < p) { dmg.cash = Math.round(Math.min(H.stealMax, Math.max(0, d.cash) * H.steal)); d.cash -= dmg.cash; me.cash += dmg.cash; const rk = Object.keys(RES).sort((a, b) => (d.res[b] || 0) - (d.res[a] || 0))[0]; dmg.res = Math.floor((d.res[rk] || 0) * H.res * storeKeep(d)); d.res[rk] -= dmg.res; me.res[rk] = (me.res[rk] || 0) + dmg.res; if (devLvl(d, h) > 0 && lv(1)) { d.dev[h]--; dmg.dev = 1; }
        sum = `your commandos seized ${money(dmg.cash)} and ${num(dmg.res)} ${rName(rk)}${dmg.dev ? `, and wrecked a development level in ${place}` : ''}`; }
      else { traced = true; d.cb = d.cb || {}; d.cb[u] = Math.max(d.cb[u] || 0, W.now + tq(W, 24 * HOUR)); me.troops = Math.max(0, (me.troops || 0) - 200); sum = `the raid on ${place} failed and your commandos were captured; ${d.name} has a 24-hour just cause against you`; dmg.failed = 1; }
      fxKind = 'air'; from = nearOwn(hexesOf(W, u)); fxN = 3;
    } else if (k === 'artillery') {
      fxKind = 'missile'; const fz = 1 / (1 + soft(d.fort, 8) * .2); /* forts soften the barrage but never stop it: fort 10 ≈ 43%, fort 25 ≈ 31%, fort 50 ≈ 24% of full damage */ dmg.troops = Math.floor((d.troops || 0) * H.troops * fz); d.troops -= dmg.troops; dmg.fort = Math.min(d.fort || 0, lv(H.fort)); d.fort = (d.fort || 0) - dmg.fort; d.stability = clamp(d.stability - 1, 0, 100);
      const mine = hexesOf(W, u); from = mine.length ? mine.sort((a, b) => kmBetween(+a, +h) - kmBetween(+b, +h))[0] : me.cap;
      sum = `${num(dmg.troops)} troops killed${dmg.fort ? ', fortifications −1' : ''}`;
    } else if (k === 'cruise') {
      scr = scrN(d); icept = R() < ftrP(d, H) ? 1 : 0; ftrDown = !!icept;
      if (!icept) { if (devLvl(d, h) > 0 && lv(1)) { d.dev[h]--; dmg.dev = 1; } dmg.infra = Math.min(d.infra || 0, lv(H.infra)); d.infra -= dmg.infra; dmg.troops = Math.floor((d.troops || 0) * H.troops); d.troops -= dmg.troops; d.stability = clamp(d.stability - 2, 0, 100);
        if (W.cfg.cruiseCut !== false && +h !== +d.cap && supplyOn(W)) { const far = supplyKm(W, v, h) > SUPPLY.full; d.cut = d.cut || {}; d.cut[h] = W.now + CRUISE.cutH * HOUR; dmg.cut = 1; if (far) { d.unrest = d.unrest || {}; d.unrest[h] = Math.max(d.unrest[h] || 0, W.now + CRUISE.unrestH * HOUR); dmg.unrest = 1; } } }
      sum = icept ? `${d.name}'s fighter jets caught it and shot it down` : `a precision hit on ${place}${dmg.dev ? ' destroyed a development level' : ''}${dmg.infra ? ', infrastructure −1' : ''}, ${num(dmg.troops)} troops killed${dmg.cut ? `, roads and depots hit: its supply is cut for ${CRUISE.cutH} hours` : ''}${dmg.unrest ? `, and unrest is spreading there for ${CRUISE.unrestH} hours` : ''}`;
    } else if (k === 'carpet') {
      fxKind = 'air'; scr = scrN(d); const A_ = Math.min(me.air, 200), E = d.air || 0; me.res.oil -= H.oilPer * A_; lost = Math.min(A_, Math.round(A_ * (E / (E + A_ * 2 + 1)) * .35)); me.air -= lost;
      const f = (A_ - lost) / Math.max(1, A_); dmg.pop = popHit(W, v, h, H.pop * f); dmg.troops = Math.floor((d.troops || 0) * H.troops * f); d.troops -= dmg.troops; dmg.infra = f > .5 ? Math.min(d.infra || 0, lv(H.infra)) : 0; d.infra -= dmg.infra; d.stability = clamp(d.stability - H.st, 0, 100); d.approval = clamp(d.approval - 3, 0, 100);
      sum = `${num(dmg.pop)} people and ${num(dmg.troops)} troops killed${dmg.infra ? ', infrastructure −1' : ''}${lost ? ` (their air defences shot down ${lost} of your ${A_} bombers)` : ''}`;
    } else if (k === 'sub') {
      fxKind = 'sea'; { const tc = coastOf(W, v); fxH = aimAt(W, v, aim, tc) ?? (tc.length ? tc[Math.floor(R() * tc.length)] : h); } from = nearOwn(coastOf(W, u)); fxN = 3; const E = d.ships || 0, sunk = Math.max(G < .6 ? 0 : 1, Math.round(E * H.sink)); dmg.ships = Math.min(E, sunk); d.ships -= dmg.ships; lost = R() < .3 ? 1 : 0; me.ships -= lost;
      sum = dmg.ships ? `${dmg.ships} of their warship${dmg.ships > 1 ? 's' : ''} torpedoed and sunk${lost ? ' (you lost a submarine)' : ''}` : `their far more advanced fleet evaded every torpedo${lost ? ' (you lost a submarine)' : ''}`;
    } else if (k === 'subsalvo') { // a submarine surfaces off their coast and fires a salvo of missiles at it
      const cnt = (me.pu || {}).sub || 1, M = 3 + cnt, dm = domeOn(W, d, h); let hits = 0; for (let i = 0; i < M; i++) { if (dm && R() < domeMis(d) * H.domeX) icept++; else hits++; } const f = hits / M * (1 + .2 * (cnt - 1));
      from = h; fxN = M; dmg.pop = popHit(W, v, h, H.pop * f); dmg.troops = Math.floor((d.troops || 0) * H.troops * f); d.troops -= dmg.troops; dmg.infra = f > .5 ? Math.min(d.infra || 0, lv(H.infra)) : 0; d.infra -= dmg.infra; d.gdp = (d.gdp || 0) * (1 - H.gdp * f); d.stability = clamp(d.stability - H.st, 0, 100);
      sum = hits ? `${hits} of ${M} missiles hit: ${num(dmg.pop)} people and ${num(dmg.troops)} troops killed${dmg.infra ? ', infrastructure −1' : ''}, GDP −${(H.gdp * f * 100).toFixed(1)}%${icept ? ` (their Golden Dome shot down ${icept})` : ''}` : `their Golden Dome shot down all ${M} missiles`;
    } else if (k === 'stealth') { // invisible to radar: no air defence or dome can stop it
      fxKind = 'air'; fxN = 1; const cnt = (me.pu || {}).bomber || 1, f = 1 + .25 * (cnt - 1);
      dmg.pop = popHit(W, v, h, H.pop * f); dmg.troops = Math.floor((d.troops || 0) * H.troops * f); d.troops -= dmg.troops; dmg.infra = Math.min(d.infra || 0, lv(H.infra)); d.infra -= dmg.infra; d.stability = clamp(d.stability - H.st, 0, 100); d.approval = clamp(d.approval - 4, 0, 100);
      sum = `the bomber slipped past every radar: ${num(dmg.pop)} people and ${num(dmg.troops)} troops killed${dmg.infra ? ', infrastructure −1' : ''}`;
    } else if (k === 'carrier') { // a carrier fleet sails to their coast, its air wing strikes, then the fleet sails home
      fxKind = 'sea'; fxN = 4; from = nearOwn(coastOf(W, u)); const cnt = (me.pu || {}).carrier || 1, f = (1 + .25 * (cnt - 1)) * Math.min(1, G);
      dmg.troops = Math.floor((d.troops || 0) * H.troops * f); d.troops -= dmg.troops; dmg.ships = Math.floor((d.ships || 0) * H.ships * f); d.ships -= dmg.ships; dmg.air = Math.floor((d.air || 0) * H.air * f); d.air -= dmg.air; d.stability = clamp(d.stability - 3, 0, 100);
      sum = `${num(dmg.troops)} troops killed, ${num(dmg.ships)} warships sunk and ${num(dmg.air)} aircraft destroyed by the carrier air wing`;
    } else if (k === 'bunker') { // Dec 6: a bomber drops a deep-penetrating bomb on the capital: forts and bunkers, not people
      fxKind = 'air'; fxN = 2; scr = scrN(d); icept = R() < ftrP(d, H) ? 1 : 0; ftrDown = !!icept; if (icept) lost = 1;
      if (!icept) { dmg.fort = Math.min(d.fort || 0, lv(H.fort)); d.fort = (d.fort || 0) - dmg.fort; dmg.troops = Math.floor((d.troops || 0) * H.troops); d.troops -= dmg.troops; const bk = batter(W, v, h, H.bat); if (bk) dmg.bat = bk; d.stability = clamp(d.stability - 2, 0, 100); }
      sum = icept ? `${d.name}'s fighter jets shot the bomber down before it reached ${place}` : `the capital's bunkers were cracked: fortifications −${dmg.fort || 0}${dmg.bat ? `, ${place} battered (defense −${Math.round(dmg.bat * BATTER.per * 100)}% for ${BATTER.h} hours)` : ''}, ${num(dmg.troops)} troops killed`;
    } else if (k === 'emp') {
      // a stronger Golden Dome is hardened against the pulse: it may survive, and if it does go down it comes back sooner
      const hasDome = d.dome && d.dome.ready <= W.now, dl = hasDome ? domeLvl(d) : 0, knock = hasDome && R() < (H.domeP[dl - 1] ?? 1), offH = hasDome ? (H.domeH[dl - 1] ?? H.h) : 0;
      if (knock) { d.empT = W.now + tq(W, offH * HOUR); d.empAt = W.now; d.empRoll = W.now + tq(W, DOMEFIX.graceH * HOUR); }
      dmg.air = Math.floor((d.air || 0) * H.air); d.air -= dmg.air; d.gdp = (d.gdp || 0) * (1 - H.gdp); penalty(W, d, { tax: H.tax }, H.h); d.stability = clamp(d.stability - 6, 0, 100);
      sum = `${num(dmg.air)} aircraft knocked out, GDP −${Math.round(H.gdp * 100)}% and tax revenue −${Math.round((1 - H.tax) * 100)}% for ${H.h} hours${knock ? `, and the Golden Dome offline for ${offH} hours` : hasDome ? `, but their level ${dl} Golden Dome withstood the pulse` : ''}`;
      if (knock) note(W, v, 'attack', `⚡ ${me.name}'s EMP knocked out your Golden Dome. It is offline for ${offH} hours and cannot stop missiles or nuclear strikes until it comes back. Repair it from your Military page: if it is still down after ${DOMEFIX.graceH} hours, each hour brings an ${Math.round(DOMEFIX.breakP * 100)}% chance that it breaks down completely and has to be rebuilt.`);
      else if (hasDome) note(W, v, 'attack', `🛡 ${me.name} hit you with an EMP, but your level ${dl} Golden Dome withstood the pulse and is still protecting you.`);
    }
    const def = defending(W, u, v), add = !traced || rogue(W, d) || def ? 0 : Math.round(H.aggr * aggrScale(W, v)), ag0 = me.aggr || 0; me.aggr = addAggr(W, me, v, add); const agUp = Math.round((me.aggr || 0) - ag0); rogueCheck(W, u);
    const apLoss = traced ? (k === 'emp' ? 5 : k === 'ballistic' ? 4 : 2) : 0; if (apLoss) me.approval = clamp(me.approval - apLoss, 0, 100);
    const who = traced ? me.name : 'Unknown hackers';
    log(me, `Your ${hvN(H)} on ${k === 'cyber' ? d.name : `${place}, ${d.name}`}: ${sum}.${k === 'cyber' ? traced ? ' The attack was traced back to you.' : ' It was not traced back to you.' : ''}`, W);
    note(W, u, 'attack', `${H.ic} Your ${hvN(H)} on ${k === 'cyber' ? d.name : `${place}, ${d.name}`}: ${sum}.`); // the attacker's result also goes to their notifications, which last longer than the log
    if (CO.who.length && k !== 'cyber') { sum += ` 🤝 Joint operation with ${CO.who.join(', ')}: +${Math.round((CO.f - 1) * 100)}% damage`; jointNews(W, u, v, CO); }
    if (!icept && BATTER.kinds.includes(k) && k !== 'bunker') { const bk = batter(W, v, h); if (bk) { sum += `; ${place} is battered (defense −${Math.round(bk * BATTER.per * 100)}% for ${BATTER.h} hours)`; dmg.bat = bk; } }
    log(d, `${H.ic} ${who} ${k === 'cyber' ? 'broke into your government networks' : `hit ${place} with ${hvA(H)}`}: ${sum}.`, W);
    note(W, v, 'attack', `${H.ic} ${who} ${k === 'cyber' ? 'launched a cyber attack on your nation' : `hit ${place} with ${hvA(H)}`}: ${sum}.`);
    if (traced) { news(W, u, icept ? `${H.ic} ${me.name} fired ${hvA(H)} at ${d.name}, but ${ftrDown ? 'their fighter jets' : 'the Golden Dome'} shot it down.` : `${H.ic} ${me.name} ${k === 'cyber' ? `launched a cyber attack on ${d.name}` : `hit ${place}, ${d.name}, with ${hvA(H)}`}.`); for (const a of allies(W, v)) if (a !== u) note(W, a, 'war', `${H.ic} ${me.name} used ${hvA(H)} on your ally ${d.name}.`); aggrHit(W, u, v, hvN(H)); }
    gainXP(W, u, 12); wwXP(W, u, 12); touch(W, u, v);
    if (fxKind) (W.strikeFx = W.strikeFx || []).push({ id: rid(), by: u, byName: me.name, to: v, toName: d.name, from, h: fxH, noburn: k === 'blockade' || k === 'sub' || k === 'raid' || k === 'emp' ? 1 : 0, place: fxH === h ? place : pname(fxH), kind: k === 'drones' ? 'air' : fxKind, heavy: k, n: fxN ? fxN : k === 'bombard' ? me.ships + lost : k === 'drones' ? 12 : k === 'carpet' ? 7 : k === 'artillery' ? 3 : 1, lost, hits: icept ? 0 : 1, icept, target: k, scr, ftr: ftrDown ? 1 : 0, t: W.now });
    return { msg: `${H.ic} ${H.n}: ${sum}.${k === 'cyber' ? traced ? ' They traced it back to you.' : ' They don\'t know it was you.' : ''}${apLoss ? ` Approval −${apLoss}.` : ''}${agUp > 0 ? ` Aggression +${agUp}.` : ''}`, heavy: { k, h, icept, traced, dmg } };
  }
  // GOLDEN DOME: a national missile shield. Very expensive, takes 12 hours to build, costs upkeep, and shoots down 75% of incoming missiles and 40% of nuclear missiles.
  const DOME = { tech: 300, rank: 5, cash: 2e9, steel: 12000, goods: 9000, oil: 6000, buildH: 48, upkeep: 1.35e6, mis: .75, nuke: .4,
    // upgrade levels: each one shoots down more missiles and has a better chance against a nuclear missile
    km: [600, 750, 900, 1050, 1200], // how far from the capital the dome reaches, by level: provinces further out are not protected
    lv: { max: 5, mis: [.75, .8, .85, .89, .92], nuke: [.4, .5, .58, .65, .72], cash: [0, 3e8, 5e8, 8e8, 1.2e9], steel: [0, 4000, 6000, 9000, 12000], goods: [0, 3000, 5000, 7000, 10000], oil: [0, 2000, 3000, 5000, 7000], tech: [300, 320, 340, 370, 400], h: [0, 6, 8, 10, 12] } };
  // running cost, billed straight from the treasury every tick once the dome is built (the boss nation's free dome is exempt)
  const domeUpkeep = (W, n) => n && n.dome && n.dome.ready <= W.now && !(n.ai && n.ai.boss) ? Math.round(DOME.upkeep * (1 + .5 * (domeLvl(n) - 1)) * W.m.upkeep) : 0;
  const domeLvl = n => n && n.dome ? clamp(n.dome.lvl || 1, 1, DOME.lv.max) : 0;
  const domeMis = n => DOME.lv.mis[domeLvl(n) - 1] || DOME.mis, domeNuke = n => DOME.lv.nuke[domeLvl(n) - 1] || DOME.nuke;
  // a dome knocked out by an EMP still comes back by itself, but the longer it stays down the more likely it fails for good: after the grace period it has a chance every hour
  // of breaking down completely (it is then gone and must be rebuilt). An emergency repair brings it back at once.
  const DOMEFIX = { graceH: 3, breakP: .08, cost: .08, lvl: .25, inc: 1 };
  const domeFixCost = (W, u) => { const n = W.A[u]; return n && n.dome ? Math.max(Math.round(LISTED.dome * DOMEFIX.cost * (1 + DOMEFIX.lvl * (domeLvl(n) - 1)) / 1e6) * 1e6, Math.round(pxInc(W, u) * DOMEFIX.inc / 1e6) * 1e6) : 0; };
  function domeFix(W, u) { const n = W.A[u]; if (!n || !n.dome) fail('You do not have a Golden Dome.'); if (!(n.empT > W.now) || n.dome.ready > W.now) fail('Your Golden Dome is not knocked out.'); const c = domeFixCost(W, u); if ((n.cash || 0) < c) fail(`An emergency repair costs ${money(c)}.`);
    n.cash -= c; delete n.empT; delete n.empAt; delete n.empRoll; log(n, `Emergency repair: the Golden Dome is back online (${money(c)}).`, W); touch(W, u); return { msg: `Repair crews brought your Golden Dome back online for ${money(c)}.` }; }
  function domeDecay(W, u, rng) { const n = W.A[u]; if (!n || !n.dome || !(n.empT > 0) || n.dome.ready > W.now || (n.ai && n.ai.boss)) return false; const R = rng || Math.random, step = tq(W, HOUR); let t = n.empRoll || ((n.empAt || W.now) + tq(W, DOMEFIX.graceH * HOUR)), ch = false;
    while (t <= Math.min(W.now, n.empT)) { ch = true; if (R() < DOMEFIX.breakP) { const lvl = domeLvl(n); n.dome = null; delete n.domePaid; delete n.empT; delete n.empAt; delete n.empRoll; n.stability = clamp((n.stability || 0) - 5, 0, 100);
        note(W, u, 'attack', `💥 Your Golden Dome broke down completely. It was left offline too long after the EMP strike and its systems failed. The level ${lvl} dome is gone and has to be rebuilt from scratch.`); news(W, u, `💥 ${n.name}'s Golden Dome has broken down completely after being left offline.`); touch(W, u); return true; } t += step; }
    if (ch) n.empRoll = t; return ch; }
  const domeEmp = (W, n) => { const t = n ? Math.max(n.empT || 0, (n.dome && n.dome.emp) || 0) : 0; return t > (W ? W.now : Date.now()) ? t : 0; };
  const domeKm = n => DOME.km[Math.max(1, domeLvl(n)) - 1] || DOME.km[0];
  const domeCovers = (n, h) => h == null || !P[h] || !n || n.cap == null || !P[n.cap] || +h === +n.cap || kmBetween(+h, +n.cap) <= domeKm(n); // only provinces within range of the capital are protected
  // Dec 6: cyber attacks with a target: the market, trade routes or the missile shield go down for 30 minutes
  const CYBER = { min: 30, modes: ['net', 'market', 'routes', 'shield'], shieldP: [.85, .75, .65, .55, .45] };
  const cyberOn = (W, n, k) => !!(n && n.cyb && n.cyb[k] > (W ? W.now : Date.now()));
  // Dec 6: fighter jets can scramble against cruise missiles and bunker busters (never more than the weapon's own limit)
  const ftrP = (d, H) => (d && (d.air || 0) >= 10 && H.ftr) ? Math.min(H.ftr, (d.air || 0) / ((d.air || 0) + 500)) : 0;
  const scrN = d => d && (d.air || 0) >= 10 ? clamp(Math.round((d.air || 0) / 40), 2, 6) : 0;
  const domeOn = (W, n, h) => !!(n && n.dome && n.dome.ready <= (W ? W.now : Date.now()) && !n.dome.off && !domeEmp(W, n) && !cyberOn(W, n, 'shield') && (n.cash || 0) >= 0 && domeCovers(n, h));
  // rarity pricing: every other player nation that already owns one makes the next nuclear deterrent or Golden Dome 1.5× more expensive (AI nations don't count)
  const RARE = { per: 1.5 };
  function rareCost(W, k, u) { const B = k === 'nuke' ? NUKE : DOME; let o = 0; for (const [id, x] of Object.entries(W.A)) if (id !== u && x && !x.ai && (k === 'nuke' ? x.nuke : x.dome)) o++; if (W.cfg && W.cfg.chaos) o = 0; // Chaos world: no scarcity price, everyone can arm up
    const m = Math.pow(RARE.per, o), r = v => Math.round(v * m); const base = k === 'nuke' ? incCost(W, u, NUKE) : LISTED.dome; return { m, owners: o, cash: gp(W, W.A[u], Math.round(base * m / 1e6) * 1e6, k === 'nuke' ? GDPPX.nuke : GDPPX.dome), steel: r(B.steel), oil: r(B.oil), goods: r(B.goods) }; }
  function canDome(W, u) {
    const n = W.A[u]; if (!n) return 'Found a nation first.';
    if (n.dome) return n.dome.ready > W.now ? 'Your Golden Dome is under construction.' : 'Your Golden Dome is already protecting your nation.';
    if ((n.tech || 0) < DOME.tech) return `The Golden Dome requires tech level ${DOME.tech}.`;
    if (!W.cfg.nukeTest && rankOf(n.xp) < DOME.rank) return `The Golden Dome requires the rank of ${RANKS[DOME.rank][1]}.`;
    { const P = rareCost(W, 'dome', u); if (n.cash < P.cash || (n.res.steel || 0) < P.steel || (n.res.goods || 0) < P.goods || (n.res.oil || 0) < P.oil) return `The Golden Dome costs ${money(P.cash)}, ${num(P.steel)} steel, ${num(P.goods)} goods and ${num(P.oil)} oil${P.owners ? ` (×${P.m < 10 ? P.m.toFixed(2).replace(/\.?0+$/, '') : Math.round(P.m)}, because ${P.owners} nation${P.owners > 1 ? 's' : ''} already ${P.owners > 1 ? 'have' : 'has'} one)` : ''}.`; }
    return null;
  }
  // MUNITIONS: each order is limited by what the factories can turn out in an hour, and the depots only hold so much
  const munLeft = (W, n) => { const q = n.munQ && W.now - n.munQ.t < tq(W, HOUR) ? n.munQ.q : 0; return Math.max(0, MUN.batch(n) - q); };
  const munRoom = n => Math.max(0, MUN.cap(n) - Math.floor((n.res && n.res.mun) || 0));
  function makeMun(W, u, q) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); q = Math.floor(Number(q)); if (!(q > 0)) fail('Enter how many munitions to make.');
    const lf = munLeft(W, n), rm = munRoom(n);
    if (!rm) fail(`Your depots are full (${num(MUN.cap(n))} munitions). Higher tech levels add depot space.`);
    if (!lf) fail(`Your factories are at full output. They can make more in ${fmtT(n.munQ.t + HOUR - W.now)}.`);
    if (q > lf) fail(`Your factories can make ${num(lf)} more munitions this hour.`);
    if (q > rm) fail(`Your depots only have room for ${num(rm)} more munitions.`);
    const c = { cash: q * MUN.cash, steel: q * MUN.steel, oil: q * MUN.oil };
    if (n.cash < c.cash || (n.res.steel || 0) < c.steel || (n.res.oil || 0) < c.oil) fail(`${num(q)} munitions need ${money(c.cash)}, ${num(c.steel)} steel and ${num(c.oil)} oil.`);
    n.cash -= c.cash; n.res.steel -= c.steel; n.res.oil -= c.oil; n.res.mun = (n.res.mun || 0) + q;
    if (!(n.munQ && W.now - n.munQ.t < tq(W, HOUR))) n.munQ = { t: W.now, q: 0 }; n.munQ.q += q;
    log(n, `Your factories made ${num(q)} munitions.`, W); touch(W, u);
    return { msg: `🎖 ${num(q)} munitions made. Stockpile: ${num(Math.floor(n.res.mun))} of ${num(MUN.cap(n))}.` };
  }
  function buildDome(W, u) {
    const why = canDome(W, u); if (why) fail(why); const n = W.A[u];
    { const P = rareCost(W, 'dome', u); n.cash -= P.cash; n.res.steel -= P.steel; n.res.goods -= P.goods; n.res.oil -= P.oil; n.domePaid = P.cash; }
    n.dome = { t: W.now, ready: W.now + tq(W, (W.cfg.nukeTest ? 60e3 : DOME.buildH * HOUR)), lvl: 1 }; n.approval = clamp(n.approval + 4, 0, 100);
    news(W, u, `🛡 ${n.name} has begun building a Golden Dome: a missile shield over the whole nation.`);
    log(n, `Construction of your Golden Dome has begun. It will be operational in ${W.cfg.nukeTest ? '1 minute' : DOME.buildH + ' hours'}.`, W); touch(W, u);
    return { msg: `🛡 Golden Dome construction has begun. It will protect your nation in ${W.cfg.nukeTest ? '1 minute' : DOME.buildH + ' hours'}.` };
  }
  function canDomeUp(W, u) {
    const n = W.A[u]; if (!n) return 'Found a nation first.'; if (!n.dome) return 'Build a Golden Dome first.'; if (n.dome.ready > W.now) return 'Your Golden Dome is still being built.';
    const l = domeLvl(n); if (l >= DOME.lv.max) return 'Your Golden Dome is already at the highest level.'; if (n.dome.up) return `Your dome is being upgraded to level ${n.dome.up.lvl}: ${fmtT(n.dome.up.ready - W.now)} left.`;
    const L = DOME.lv; if ((n.tech || 0) < L.tech[l]) return `Level ${l + 1} needs tech level ${L.tech[l]}.`;
    if (n.cash < domeUpCash(W, n, l) || (n.res.steel || 0) < L.steel[l] || (n.res.goods || 0) < L.goods[l] || (n.res.oil || 0) < L.oil[l]) return `Level ${l + 1} costs ${money(domeUpCash(W, n, l))}, ${num(L.steel[l])} steel, ${num(L.goods[l])} goods and ${num(L.oil[l])} oil.`;
    return '';
  }
  const domeUpCash = (W, n, l) => gp(W, n, LISTED.domeLv[l] || 0, GDPPX.domeLv[l] || 0);
  function domeUp(W, u) {
    const why = canDomeUp(W, u); if (why) fail(why); const n = W.A[u], l = domeLvl(n), L = DOME.lv;
    const upC = domeUpCash(W, n, l); n.cash -= upC; n.res.steel -= L.steel[l]; n.res.goods -= L.goods[l]; n.res.oil -= L.oil[l];
    n.dome.up = { lvl: l + 1, ready: W.now + tq(W, (W.cfg.nukeTest ? 60e3 : L.h[l] * HOUR)) }; log(n, `Golden Dome upgrade to level ${l + 1} has begun (${money(upC)}).`, W); touch(W, u);
    return { msg: `🛡 Upgrading your Golden Dome to level ${l + 1}: ready in ${W.cfg.nukeTest ? '1 minute' : L.h[l] + ' hours'}. It keeps protecting you at level ${l} meanwhile, then stops ${Math.round(L.mis[l] * 100)}% of missiles and has a ${Math.round(L.nuke[l] * 100)}% chance against a nuclear missile.` };
  }
  // nuclear test in the open ocean: for nations with a nuclear program but no warhead. Once a week; it pushes aggression to 70 (sanctions, nearly rogue).
  const NTEST = { cash: 5e6, cdD: 7, aggr: 70 };
  const RAD_ = Math.PI / 180;
  const gcDist = (a, b) => { const p1 = a[1] * RAD_, p2 = b[1] * RAD_, dl = (b[0] - a[0]) * RAD_; return Math.acos(Math.max(-1, Math.min(1, Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl)))) * 6371; };
  const destPt = (c, brg, km) => { const d = km / 6371, b = brg * RAD_, p1 = c[1] * RAD_, l1 = c[0] * RAD_, p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b)), l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2)); return [((l2 / RAD_ + 540) % 360) - 180, p2 / RAD_]; };
  // the server can supply a real coastline test (point -> is it land?); without it, distance from provinces is used
  let landTest = null; const setLandTest = fn => { landTest = fn; };
  const openWater = pt => !landTest || ![0, 60, 120, 180, 240, 300].some(b => landTest(destPt(pt, b, 100))) && !landTest(pt);
  // the open-water point (far from every province, at least 100 km from any coast) closest to the nation's capital, 500 to 2,500 km out
  function oceanSite(W, u, rng) {
    const c = P[W.A[u].cap].c; let best = null;
    for (const km of [500, 800, 1200, 1700, 2500]) {
      for (let i = 0; i < 36; i++) { const pt = destPt(c, i * 10 + (rng ? rng() * 6 : 0), km); if (Math.abs(pt[1]) > 72) continue; let m = 1e9; for (const p of P) { const d = gcDist(pt, p.c); if (d < m) m = d; if (m < (landTest ? 250 : 380)) break; } if (m >= (landTest ? 250 : 380) && openWater(pt) && (!best || m > best.m)) best = { pt, m }; }
      if (best) break;
    }
    return best ? best.pt.map(x => Math.round(x * 100) / 100) : destPt(c, 180, 1500);
  }
  const oceanName = ([lon, lat]) => (lat > 51 && lat < 66 && lon > -95 && lon < -76) ? 'Hudson Bay' : (lat > 36 && lat < 47.5 && lon > 46.5 && lon < 55.5) ? 'Caspian Sea' : (lat > 40.5 && lat < 47 && lon > 27 && lon < 42) ? 'Black Sea' : lat > 66 ? 'Arctic Ocean' : lat < -55 ? 'Southern Ocean' : (lat > 30 && lat < 46 && lon > -6 && lon < 36) ? 'Mediterranean Sea' : (lon > -80 && lon < 20 && !(lat < 10 && lon < -70)) ? 'Atlantic Ocean' : ((lon >= 20 && lon < 120 && lat < 28) || (lon >= 115 && lon < 147 && lat < -30)) ? 'Indian Ocean' : 'Pacific Ocean';
  const inOcean = o => o === 'Hudson Bay' ? 'Hudson Bay' : 'the ' + o;
  function nukeTest(W, u, rng, delay) {
    delay = [0, 5, 10, 15].includes(Number(delay)) ? Number(delay) : 5; // minutes of warning before the 30-second countdown
    const n = W.A[u]; if (!n) fail('Found a nation first.');
    if (!n.nuke) fail('You need a nuclear deterrent before you can test one.');
    if (n.warhead) fail('Your program has moved on to a launchable warhead. Tests are for nations with a nuclear program and no warhead.');
    if (W.m.npt) fail('The Non-proliferation Treaty is in force: nuclear tests are banned until it expires.');
    if (W.m.nonukes) fail('A World Council nuclear weapons ban is in force: no nuclear tests until it expires.');
    const wait = (n.cd && n.cd.ntest || 0) - W.now; if (wait > 0) fail(`Your next nuclear test can be held in ${wait > 48 * HOUR ? Math.ceil(wait / 864e5) + ' days' : fmtT(wait)}.`);
    if (n.ntestAt && n.ntestAt > W.now) fail('Your test is already scheduled.');
    if (n.cash < NTEST.cash) fail(`A nuclear test costs ${money(NTEST.cash)}.`);
    const go = W.now + tq(W, delay * 60e3);
    n.cash -= NTEST.cash; n.cd = n.cd || {}; n.cd.ntest = W.now + tq(W, NTEST.cdD * 24 * HOUR); n.ntest = go; n.ntestAt = go;
    n.aggr = Math.max(n.aggr || 0, NTEST.aggr); n.stability = clamp(n.stability + 4, 0, 100); n.approval = clamp(n.approval + 3, 0, 100); rogueCheck(W, u);
    const at = oceanSite(W, u, rng), ocean = oceanName(at);
    news(W, u, delay ? `☢ ${n.name} has announced a nuclear test in ${inOcean(ocean)} in ${delay} minutes. Watch the globe.` : `☢ ${n.name} has begun the countdown to a nuclear test in ${inOcean(ocean)}. Watch the globe.`);
    log(n, `You announced a nuclear test in ${inOcean(ocean)}. The world is alarmed: your aggression is now ${Math.round(n.aggr)} and you are under international sanctions.`, W);
    (W.ntestFx = W.ntestFx || []).push({ id: rid(), by: u, byName: n.name, at, ocean, t: W.now, go, delay });
    touch(W, u);
    return { msg: `${delay ? `Nuclear test scheduled: the world has been warned, and the countdown begins in ${delay} minutes` : 'The countdown has begun'} in ${inOcean(ocean)}. Your aggression is now ${Math.round(n.aggr)}: you are under sanctions, one step from rogue status.` };
  }
  function buildNuke(W, u) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (n.nuke) fail('You already have a nuclear deterrent.');
    if ((n.nukeBan || 0) > W.now) fail(`You dismantled your nuclear program recently. You can start a new one in ${fmtT(n.nukeBan - W.now)}.`);
    if (W.m.npt) fail('The Non-proliferation Treaty is in force. No nation may start a nuclear program until it expires.');
    if ((n.tech || 0) < NUKE.tech) fail(`A nuclear program requires tech level ${NUKE.tech}.`);
    if (!W.cfg.nukeTest && rankOf(n.xp) < NUKE.rank) fail(`A nuclear program requires the rank of ${RANKS[NUKE.rank][1]}.`);
    const P = rareCost(W, 'nuke', u);
    if (n.cash < P.cash || n.res.steel < P.steel || n.res.oil < P.oil || n.res.goods < P.goods) fail(`Requires ${money(P.cash)}, ${num(P.steel)} steel, ${num(P.oil)} oil and ${num(P.goods)} goods${P.owners ? ` (×${P.m < 10 ? P.m.toFixed(2).replace(/\.?0+$/, '') : Math.round(P.m)}, because ${P.owners} nation${P.owners > 1 ? 's' : ''} already ${P.owners > 1 ? 'have' : 'has'} a deterrent)` : ''}.`);
    n.cash -= P.cash; n.res.steel -= P.steel; n.res.oil -= P.oil; n.res.goods -= P.goods; n.nuke = W.now; n.nukePaid = P.cash; // refunds on disarming use what was actually paid
    n.aggr = Math.min(100, (n.aggr || 0) + 40); n.stability = clamp(n.stability + 5, 0, 100); rogueCheck(W, u);
    news(W, u, `☢ ${n.name} has built a nuclear deterrent. The world is on alert.`); log(n, 'Your nuclear deterrent is operational. Your capital now defends twice as hard and makes a last stand twice as long, and if it ever falls your last missile fires at the conqueror. The world will not forget.', W);
    for (const v of Object.keys(W.A)) if (v !== u) note(W, v, 'war', `☢ ${n.name} has built a nuclear deterrent.`);
    gainXP(W, u, 50); touch(W, u); return { msg: 'Your nuclear deterrent is operational.' };
  }
  // admin "nuke test mode": no 24h wait, warheads arm in 1 minute, no 7-day lockout
  const nkT = W => W.cfg.nukeTest ? { holdH: 0, buildH: 1 / 60, cdD: 0, warH: 0 } : W.cfg.chaos ? { ...WARHEAD, holdH: 0, buildH: 1, cdD: 1 / 24, warH: 0 } : WARHEAD; // Chaos world: an hour of war, an hour to build, an hour between launches (all then sped up)
  function canWarhead(W, u) {
    const n = W.A[u]; if (!n) return 'Found a nation first.';
    if (!n.nuke) return 'You need an operational nuclear deterrent first.';
    if (W.m.npt && !n.warhead) return 'The Non-proliferation Treaty is in force. No warheads may be assembled until it expires.';
    if (measure(W, n, 'inspected') && !n.warhead) return `World Council inspectors are monitoring your program. No new warhead for ${fmtT(n.inspected - W.now)}.`;
    if (n.warhead) return n.warhead.ready > W.now ? `A warhead is already being assembled: ready in ${fmtT(n.warhead.ready - W.now)}.` : 'You already have an armed warhead.';
    if (W.now - n.nuke < tq(W, nkT(W).holdH * HOUR)) return `Your deterrent must be operational for ${fmtT(tq(W, nkT(W).holdH * HOUR))} first: ${fmtT(tq(W, nkT(W).holdH * HOUR) - (W.now - n.nuke))} left.`;
    if (left(W, n, 'warhead') && !W.cfg.nukeTest) return `After a launch, a new warhead takes time to approve: ${fmtT(left(W, n, 'warhead'))} left.`;
    if ((n.tech || 0) < WARHEAD.tech) return `A launchable warhead requires tech level ${WARHEAD.tech}.`;
    if (!W.cfg.nukeTest && rankOf(n.xp) < WARHEAD.rank) return `A launchable warhead requires the rank of ${RANKS[WARHEAD.rank][1]}.`;
    if (n.cash < warheadCost(W, u) || n.res.steel < WARHEAD.steel || n.res.oil < WARHEAD.oil || n.res.goods < WARHEAD.goods) return `Requires ${money(warheadCost(W, u))}, ${num(WARHEAD.steel)} steel, ${num(WARHEAD.oil)} oil and ${num(WARHEAD.goods)} goods.`;
    return null;
  }
  function buildWarhead(W, u) {
    const why = canWarhead(W, u); if (why) fail(why); const n = W.A[u];
    n.cash -= warheadCost(W, u); n.res.steel -= WARHEAD.steel; n.res.oil -= WARHEAD.oil; n.res.goods -= WARHEAD.goods;
    n.warhead = { t: W.now, ready: W.now + tq(W, nkT(W).buildH * HOUR) }; n.aggr = Math.min(100, (n.aggr || 0) + 20); rogueCheck(W, u);
    news(W, u, `☢ Intelligence agencies report that ${n.name} is assembling a launchable nuclear warhead.`);
    log(n, `Warhead assembly has begun. It will be armed in ${fmtT(tq(W, nkT(W).buildH * HOUR))}.`, W);
    for (const v of Object.keys(W.A)) if (v !== u && !W.A[v].ai) note(W, v, 'war', `☢ ${n.name} is assembling a launchable nuclear warhead. It will be armed in ${fmtT(tq(W, nkT(W).buildH * HOUR))}.`);
    touch(W, u); return { msg: `Warhead assembly begun — armed in ${fmtT(tq(W, nkT(W).buildH * HOUR))}.` };
  }
  function spendWarhead(W, me) { if ((me.whStock || 0) > 0) { me.whStock--; me.warhead = { t: W.now, ready: W.now }; return; } me.whStock = 0; me.warhead = null; me.cd.warhead = W.now + tq(W, nkT(W).cdD * 24 * HOUR); } // a spare from the stockpile is armed at once
  const warheadReady = (W, n) => !!(n && n.warhead && (n.warhead === 2 || n.warhead.ready <= W.now || (W.cfg.nukeTest && n.warhead.t + 60e3 <= W.now)));
  // was this nation nuked by v in the last 72 hours? (any of its attackers, not only the latest)
  const struckBy = (W, me, v) => !!(me && ((me.nuked && me.nuked.by === v && W.now - me.nuked.t < 72 * HOUR) || ((me.nukedBy || {})[v] && W.now - me.nukedBy[v] < 72 * HOUR)));
  function canLaunch(W, u, v) {
    const me = W.A[u], d = W.A[v]; if (!me) return 'Found a nation first.'; if (!d || v === u) return 'Unknown nation.';
    if ((d.wgz || 0) > W.now) return `${d.name} is away at war games and cannot be touched until they end.`;
    if (!W.cfg.war) return 'Warfare is currently disabled by the administrators.';
    if (W.m.nonukes) return 'A World Council nuclear weapons ban is in force: no launches until it expires.';
    if (d.ai && d.ai.boss && me.bossNuke && W.now - me.bossNuke < BOSSNUKE.cdD * 864e5) return `You can nuke a Rising Power once every ${BOSSNUKE.cdD} days: ${fmtT(me.bossNuke + BOSSNUKE.cdD * 864e5 - W.now)} left.`;
    if (!warheadReady(W, me)) return me.warhead ? `Your warhead is not armed yet: ${fmtT(me.warhead.ready - W.now)} left.` : 'You have no armed warhead.';
    if (!atWar(W, u, v)) return `You are not at war with ${d.name}. Declare war first.`;
    { const cf = ceasefireMsg(W, me, d); if (cf) return cf; }
    const mob = tq(W, W.m.mobilize * MIN); if (W.now - warSince(W, u, v) < mob) return `Forces are mobilizing — ready in ${fmtT(mob - (W.now - warSince(W, u, v)))}.`;
    if (!d.ai && d.vac > W.now) return `${d.name} is on vacation.`;
    if (!d.ai && d.idle) return `${d.name}’s leader has been away for over a week, so its land is going back to unclaimed land. It cannot be attacked.`;
    if (!d.ai && !d.protOff && W.now - d.created < W.cfg.protectH * HOUR) return `${d.name} is under new-nation protection.`;
    if (shieldOn(W, d)) return `${d.name} is rebuilding under international protection for another ${fmtT(d.shield - W.now)}.`;
    // no waiting period: once at war (after the usual few minutes of mobilizing) an armed warhead can be launched
    if (!W.cfg.nukeTest && !struckBy(W, me, v) && W.now - warSince(W, u, v) < tq(W, nkT(W).warH * HOUR)) return `A nuclear strike is a last resort: you must be at war with ${d.name} for ${fmtT(tq(W, nkT(W).warH * HOUR))} first (${fmtT(tq(W, nkT(W).warH * HOUR) - (W.now - warSince(W, u, v)))} left).`;
    // several nations may strike the same country, one after another (each strike adds its own damage)
    return null;
  }
  // the warhead used on the Rising Power: no rebuild wait, and it is owed back (armed) once that Rising Power is gone
  function bossSpend(W, me, v) { if ((me.whStock || 0) > 0) { me.whStock--; me.warhead = { t: W.now, ready: W.now }; } else me.warhead = null; me.whOwed = [...(me.whOwed || []), v]; me.bossNuke = W.now; }
  function bossPenalty(W, me) { me.aggr = Math.min(100, (me.aggr || 0) + BOSSNUKE.aggr); me.approval = clamp(me.approval - 5, 0, 100); }
  // hand back warheads owed for strikes on a Rising Power that has now fallen. Returns how many came back.
  function whRestock(W) { let n_ = 0; for (const [u, n] of Object.entries(W.A)) { if (!(n.whOwed || []).length) continue; const keep = [];
      for (const v of n.whOwed) { const b = W.A[v]; if (b && b.ai && b.ai.boss) { keep.push(v); continue; } if (n.nukeBan > W.now) continue;
        if (!n.warhead) n.warhead = { t: W.now, ready: W.now }; else n.whStock = (n.whStock || 0) + 1; n_++; note(W, u, 'war', `☢ The Rising Power has fallen: the warhead you used on it is back in your arsenal, armed and ready.`); }
      n.whOwed = keep; if (!keep.length) delete n.whOwed; touch(W, u); } return n_; }
  const DETFIRE = { f: .5, cdH: 24 }, detFireOn = W => !!(W.cfg && W.cfg.detFire !== false && !W.cfg.fresh && !W.cfg.chaos);
  function detonate(W, u, v, h, retaliation, f) {
    const me = W.A[u], d = W.A[v], pct = x => Math.round(x * 100); f = f || 1; // f < 1: a smaller warhead (the deterrent's automatic second strike is half size)
    // ground zero
    const loss = { pop: tpOn(W) && tpSync(W, v) && d.tp[h] != null ? (() => { const tp = d.tp; let l = Math.round(tp[h] * TPOP.nukeGz * f * cdF(d)); tp[h] -= l; for (const k of nbrs(+h)) if (tp[k] != null) { const x = Math.round(tp[k] * TPOP.nukeNear * f * cdF(d)); tp[k] -= x; l += x; } return l; })() : Math.round(d.pop * .45 * f * cdF(d)), troops: Math.floor((d.troops || 0) * .7 * f * cdF(d)), ships: Math.floor((d.ships || 0) * .5 * f), air: Math.floor((d.air || 0) * .6 * f), infra: Math.min(d.infra || 0, Math.round(5 * f)) };
    d.pop = Math.max(0, d.pop - loss.pop); d.troops -= loss.troops; d.ships -= loss.ships; d.air -= loss.air; d.infra -= loss.infra; d.gdp = (d.gdp || 0) * (1 - .6 * f);
    for (const r in RES) d.res[r] = Math.floor((d.res[r] || 0) * (1 - .55 * f));
    d.approval = clamp(d.approval - 35 * f, 0, 100); d.stability = clamp(d.stability - 50 * f, 0, 100); d.health = clamp((d.health || 50) - 35 * f, 0, 100); d.morale = clamp((d.morale || 50) - 35 * f, 0, 100);
    d.nuked = { t: W.now, until: Math.max(W.now + tq(W, WARHEAD.nukedH * HOUR), d.nuked && d.nuked.until || 0), h: +h, by: u, byName: me.name, taxOk: 1 }; // the target keeps collecting taxes; the launcher loses them instead (below)
    const boss = !retaliation && !!(d.ai && d.ai.boss); // a strike on the Rising Power: no fallout, no rogue status, only +25 aggression
    if (!(retaliation || struckBy(W, me, v) || boss)) me.nukeTax = Math.max(me.nukeTax || 0, W.now + tq(W, WARHEAD.nukedH * HOUR)); // a second strike in self-defense is exempt
    d.nukedBy = Object.fromEntries(Object.entries({ ...(d.nukedBy || {}), [u]: W.now }).filter(([, t]) => W.now - t < 72 * HOUR));
    // fallout zone and worldwide nuclear winter
    const hit = [];
    for (const x of boss ? [] : Object.keys(W.A)) {
      const n = W.A[x]; if (x === v) continue; if (f >= 1) n.winter = Math.max(n.winter || 0, W.now + tq(W, WARHEAD.winterH * HOUR)); /* a small second strike causes fallout nearby but no worldwide winter */ n.health = clamp((n.health || 50) - 3, 0, 100); n.stability = clamp(n.stability - 3, 0, 100);
      const near = hexesOf(W, x).some(k => kmBetween(+k, +h) <= WARHEAD.km);
      if (near) { n.fallout = Math.max(n.fallout || 0, W.now + tq(W, WARHEAD.falloutH * HOUR)); n.pop = Math.round(n.pop * .9); n.health = clamp(n.health - 20, 0, 100); n.approval = clamp(n.approval - 15, 0, 100); n.stability = clamp(n.stability - 8, 0, 100); hit.push(x);
        // the fallout makes them furious: a just cause to fight the launcher for a week (attacking it adds no aggression), and some AI nations go to war over it
        if (x !== u) { n.cb = n.cb || {}; n.cb[u] = Math.max(n.cb[u] || 0, W.now + tq(W, WARHEAD.angerD * 864e5)); n.nukeGrudge = { ...(n.nukeGrudge || {}), [u]: W.now }; }
        note(W, x, 'war', `☢ Radioactive fallout from ${me.name}'s strike on ${d.name} is drifting over your nation: population −10%, health −20, approval −15, tax revenue halved for ${WARHEAD.falloutH} hours. You have a just cause against ${me.name} for ${WARHEAD.angerD} days.`); }
      touch(W, x);
    }
    // the attacker becomes a pariah. A second strike (automatic retaliation, or answering a nation that nuked you in the last 72 hours) is defense, not aggression.
    const secondStrike = retaliation || struckBy(W, me, v) || boss;
    if (boss) { bossSpend(W, me, v); bossPenalty(W, me); } else spendWarhead(W, me);
    // AI nations poisoned by the fallout may declare war on the launcher (unless they are its allies)
    if (!secondStrike) for (const x of hit) { const n = W.A[x]; if (x === u || !n || !n.ai || n.ai.boss || atWar(W, x, u) || allies(W, u).includes(x) || Math.random() >= WARHEAD.aiWar) continue;
      setRel(n, u, 'war', W.now); setRel(n, u, 'unally', W.now); setRel(n, u, 'untrade', W.now); n.rel[u].fair = 1; n.rel[u].def = 1;
      log(n, `${n.name} declared war on ${me.name} after its nuclear fallout poisoned our people.`, W); note(W, u, 'war', `☢ ${n.name} declared war on you: your fallout poisoned its people.`); news(W, x, `${n.name} declared war on ${me.name} after nuclear fallout drifted over its land.`); touch(W, x); }
    if (!secondStrike) {
      me.aggr = 100; me.rogue = Math.max(me.rogue || 0, W.now + tq(W, WARHEAD.rogueH * HOUR)); me.nukeRogue = W.now; // rogue status from a nuke can't be bought off or voted away
      for (const a of allies(W, u)) { setRel(W.A[a], u, 'unally', W.now); note(W, a, 'diplo', `You ended your alliance with ${me.name} after its nuclear strike.`); touch(W, a); }
    }
    if (!boss) me.approval = clamp(me.approval - (secondStrike ? 5 : me.gov === 'dic' ? 5 : 20), 0, 100);
    const sum = `${num(loss.pop)} people and ${num(loss.troops)} troops killed${loss.infra ? `, ${loss.infra} infrastructure level${loss.infra > 1 ? 's' : ''} destroyed` : ''}, GDP −60%${(me.nukeTax || 0) > W.now ? `. Your own tax collection is suspended for ${WARHEAD.nukedH} hours` : ''}`;
    log(me, `☢ Your nuclear strike on ${pname(h)} (${d.name}): ${sum}.${boss ? ` A strike on the Rising Power: +${BOSSNUKE.aggr} aggression, no fallout, and your warhead comes back once it falls.` : secondStrike ? '' : ` Your nation is now a rogue state for at least ${WARHEAD.rogueH} hours.`}`, W);
    log(d, `☢ ${me.name} detonated a nuclear weapon over ${pname(h)}: ${sum}.`, W);
    note(W, v, 'attack', `☢ ${me.name} launched a nuclear strike on ${pname(h)}. ${sum}.`);
    news(W, u, `☢ ${retaliation ? 'RETALIATION — ' : ''}${me.name} has launched a nuclear strike on ${d.name}. ${pname(h)} is in ruins${boss ? '' : ' and fallout is spreading'}.`);
    if (!boss) for (const x of Object.keys(W.A)) if (x !== u && x !== v && !W.A[x].ai && !hit.includes(x)) note(W, x, 'war', `☢ ${me.name} has launched a nuclear strike on ${d.name}. The world enters a nuclear winter for ${WARHEAD.winterH} hours.`);
    try { if (owner(W, +h) === v) batter(W, v, +h, 2); } catch (e) {}
    aggrHit(W, u, v, 'nuclear strike'); (W.nukeFx = W.nukeFx || []).push({ by: u, byName: me.name, to: v, toName: d.name, from: me.cap, h: +h, place: pname(h), retaliation: !!retaliation, t: W.now });
    touch(W, u, v); return sum;
  }
  // a Golden Dome destroyed the nuclear missile in flight: no detonation, but the warhead is spent and the launch still counts
  function interceptNuke(W, u, v, h, retaliation) {
    const me = W.A[u], d = W.A[v], boss = !retaliation && !!(d.ai && d.ai.boss), secondStrike = retaliation || struckBy(W, me, v) || boss;
    if (boss) { bossSpend(W, me, v); bossPenalty(W, me); } else spendWarhead(W, me);
    if (!secondStrike) { me.aggr = 100; me.rogue = Math.max(me.rogue || 0, W.now + tq(W, WARHEAD.rogueH * HOUR)); me.nukeRogue = W.now; for (const a of allies(W, u)) { setRel(W.A[a], u, 'unally', W.now); note(W, a, 'diplo', `You ended your alliance with ${me.name} after it launched a nuclear missile.`); touch(W, a); } }
    if (!boss) me.approval = clamp(me.approval - (secondStrike ? 3 : 12), 0, 100); d.approval = clamp(d.approval + 8, 0, 100); d.stability = clamp(d.stability + 5, 0, 100);
    news(W, u, `☢ ${me.name} launched a nuclear missile at ${d.name}, but ${d.name}'s Golden Dome intercepted it high above ${pname(h)}.`);
    note(W, v, 'attack', `🛡 Your Golden Dome intercepted a nuclear missile launched by ${me.name}!`); log(d, `🛡 Your Golden Dome intercepted a nuclear missile launched by ${me.name} at ${pname(h)}.`, W);
    aggrHit(W, u, v, 'nuclear strike'); (W.nukeFx = W.nukeFx || []).push({ by: u, byName: me.name, to: v, toName: d.name, from: me.cap, h: +h, place: pname(h), retaliation: !!retaliation, intercepted: true, t: W.now });
    touch(W, u, v);
  }
  function launchNuke(W, u, v, h, rng) { dropShield(W.A[u]);
    const why = canLaunch(W, u, v); if (why) fail(why); const d = W.A[v]; const R = rng || Math.random;
    h = h == null || h === '' ? d.cap : Number(h); if (owner(W, h) !== v) fail(`That province does not belong to ${d.name}.`);
    if (domeOn(W, d, h) && R() < domeNuke(d)) { interceptNuke(W, u, v, h, false); return { msg: `☢ Launch confirmed, but ${d.name}'s Golden Dome intercepted your missile before it could detonate. Your warhead is spent.`, intercepted: true }; }
    const sum = detonate(W, u, v, h, false);
    // mutually assured destruction: an armed warhead fires back automatically (and the attacker's own dome may stop it)
    let mad = '';
    // Dec 4: it aims at the attacker's biggest city that its Golden Dome does not cover (most developed, then most people), and only at the capital when the dome covers everything
    // Dec 4: a nation with a nuclear program can pick its own fire-back target ahead of time: any province of any other nation. It fires there whoever nuked it, and if the target's owner was not already at war with it, war is declared automatically (a second strike, so no rogue status).
    const pick = d.madH != null && P[d.madH] ? owner(W, +d.madH) : null, picked = pick && pick !== v && W.A[pick] && !(W.A[pick].ai && W.A[pick].ai.boss) && (pick === u || !friendOf(W, v, pick)) ? +d.madH : null; // a target that has since become a friend is skipped
    const madT = picked != null ? picked : (() => { const at = W.A[u]; if (!at) return null; const open = hexesOf(W, u).map(Number).filter(k => !domeOn(W, at, k)); if (!open.length) return at.cap; return open.sort((a, b) => devLvl(at, b) - devLvl(at, a) || (P[b].m || 0) - (P[a].m || 0) || kmBetween(a, at.cap) - kmBetween(b, at.cap))[0]; })();
    const tv = madT != null ? owner(W, madT) : null;
    if (warheadReady(W, d) && tv && W.A[tv] && d.autoFire !== false) { const T_ = W.A[tv];
      if (tv !== u && !atWar(W, v, tv)) { const t = W.now; setRel(d, tv, 'war', t); setRel(d, tv, 'unally', t); setRel(d, tv, 'untrade', t); d.rel[tv].fair = 1; d.rel[tv].def = 1; news(W, v, `☢ ${d.name} was nuked and its pre-set fire-back target belongs to ${T_.name}: ${d.name} is now at war with ${T_.name}.`); note(W, tv, 'war', `☢ ${d.name} was nuked, and its automatic fire-back was aimed at you. You are now at war with ${d.name}.`); }
      if (domeOn(W, T_, madT) && R() < domeNuke(T_)) { interceptNuke(W, v, tv, madT, true); mad = tv === u ? ` ${d.name} fired back automatically, but your Golden Dome intercepted its missile.` : ` ${d.name} fired back automatically at ${T_.name}, whose Golden Dome intercepted it.`; }
      else { detonate(W, v, tv, madT, true); mad = tv === u ? ` ${d.name} had an armed warhead and retaliated automatically against ${+madT === +W.A[u].cap ? 'your capital' : pname(madT)}.` : ` ${d.name}'s armed warhead fired automatically at its pre-set target, ${pname(madT)} in ${T_.name}.`; } }
    // DETERRENT SECOND STRIKE (Dec 4, real world only: it starts once the season is over). Every nuclear deterrent fires back by itself when its nation is nuked, even without a built warhead:
    // a half-size missile at the pre-set fire-back target (or the attacker's biggest city outside its dome), at most once every 24 hours. A built, armed warhead fires instead at full size.
    if (!mad && detFireOn(W) && d.nuke && W.now - d.nuke >= tq(W, nkT(W).holdH * HOUR) && tv && W.A[tv] && W.now - (d.detT || 0) >= DETFIRE.cdH * HOUR) { const T_ = W.A[tv]; d.detT = W.now;
      if (tv !== u && !atWar(W, v, tv)) { const t = W.now; setRel(d, tv, 'war', t); setRel(d, tv, 'unally', t); setRel(d, tv, 'untrade', t); d.rel[tv].fair = 1; d.rel[tv].def = 1; news(W, v, `☢ ${d.name} was nuked and its deterrent's fire-back target belongs to ${T_.name}: ${d.name} is now at war with ${T_.name}.`); note(W, tv, 'war', `☢ ${d.name} was nuked, and its deterrent fired back at you. You are now at war with ${d.name}.`); }
      if (domeOn(W, T_, madT) && R() < domeNuke(T_)) { interceptNuke(W, v, tv, madT, true); mad = ` ${d.name}'s nuclear deterrent fired back automatically, but ${tv === u ? 'your' : T_.name + "'s"} Golden Dome intercepted it.`; }
      else { detonate(W, v, tv, madT, true, DETFIRE.f); mad = ` ${d.name}'s nuclear deterrent fired back automatically: a smaller missile struck ${tv === u ? (+madT === +W.A[u].cap ? 'your capital' : pname(madT)) : pname(madT) + ' in ' + T_.name}.`; } }
    return { msg: `☢ Detonation confirmed — ${sum}.${mad}`, nuked: { h, sum, mad: !!mad } };
  }
  // collective defense: a pact member goes to war with whoever attacked a fellow member (fair war: the aggressor started it)
  function pactWar(W, m, aggr, victim) {
    const me = W.A[m], them = W.A[aggr], vic = W.A[victim]; if (!me || !them || !vic || m === aggr || atWar(W, m, aggr)) return false;
    const t = W.now; setRel(me, aggr, 'war', t); setRel(me, aggr, 'unally', t); setRel(me, aggr, 'untrade', t); me.rel[aggr].fair = 1; me.rel[aggr].def = 1;
    log(me, `Under the Collective Defense Pact you are now at war with ${them.name}, which attacked ${vic.name}.`, W); log(them, `${me.name} declared war on you under a Collective Defense Pact after your attack on ${vic.name}.`, W);
    note(W, m, 'war', `Collective Defense Pact: ${them.name} attacked ${vic.name}. You are now at war with ${them.name}.`); note(W, aggr, 'war', `${me.name} has declared war on you under a Collective Defense Pact.`);
    touch(W, m, aggr); return true;
  }
  // ---------- SURRENDER TERMS (Dec 5): a peace offer can carry concessions from the nation that makes it: provinces handed over, money paid in daily instalments, and a promise to stand down.
  // The terms take effect only if the other side accepts. They are stored on the offering nation (pterms[to]) and vanish when the offer is withdrawn or declined.
  const TERMS = { maxProv: 10, maxDays: 7, maxDemil: 3, maxCash: 1e15, provGapH: 72 };
  function termsClean(W, u, raw) { if (!raw || typeof raw !== 'object') return null; const me = W.A[u];
    const prov = [...new Set((Array.isArray(raw.prov) ? raw.prov : []).map(Number))].filter(h => W.OWN[h] && W.OWN[h].u === u && +h !== +me.cap).slice(0, TERMS.maxProv);
    const cash = clamp(Math.floor(+raw.cash || 0), 0, TERMS.maxCash), days = clamp(Math.floor(+raw.days || 1), 1, TERMS.maxDays), demil = clamp(Math.floor(+raw.demil || 0), 0, TERMS.maxDemil);
    if (!prov.length && !cash && !demil) return null; return { prov, cash, days: cash ? days : 0, demil }; }
  // Dec 6: demands in a peace offer: what the OTHER side would hand over (their provinces, money, a stand-down)
  function demClean(W, v, raw) { if (!raw || typeof raw !== 'object') return null; const d = W.A[v]; if (!d) return null;
    const prov = [...new Set((Array.isArray(raw.prov) ? raw.prov : []).map(Number))].filter(h => W.OWN[h] && W.OWN[h].u === v && +h !== +d.cap).slice(0, TERMS.maxProv);
    const cash = clamp(Math.floor(+raw.cash || 0), 0, TERMS.maxCash), days = clamp(Math.floor(+raw.days || 1), 1, TERMS.maxDays), demil = clamp(Math.floor(+raw.demil || 0), 0, TERMS.maxDemil);
    if (!prov.length && !cash && !demil) return null; return { prov, cash, days: cash ? days : 0, demil }; }
  const TALKS = { min: 15, rounds: 6 };
  const talksClear = (n, v) => { for (const k of ['pdem', 'pctr', 'prnd']) if (n[k] && n[k][v] != null) { n[k] = { ...n[k] }; delete n[k][v]; } };
  // a counteroffer nobody answered lapses after 15 minutes, and the war goes on
  function talksTick(W, u) { const n = W.A[u]; if (!n || !n.pctr) return false; let ch = false;
    for (const [v, t0] of Object.entries(n.pctr)) { if (W.now - t0 < TALKS.min * MIN) continue; ch = true; const them = W.A[v];
      if (them && atWar(W, u, v) && (R(W, u, v).peace || 0) > warSince(W, u, v)) { setRel(n, v, 'peace', 0); if (n.pterms && n.pterms[v]) { n.pterms = { ...n.pterms }; delete n.pterms[v]; }
        note(W, u, 'diplo', `🕊 ${them.name} did not answer your counteroffer in time. The peace talks broke down and the war goes on.`); note(W, v, 'diplo', `🕊 You did not answer ${n.name}'s counteroffer in time. The peace talks broke down and the war goes on.`); touch(W, v); }
      talksClear(n, v); }
    if (n.pctr && !Object.keys(n.pctr).length) delete n.pctr; return ch; }
  function termsTxt(T) { if (!T) return ''; const a = [];
    if (T.prov && T.prov.length) a.push(T.prov.length <= 3 ? `hands over ${T.prov.map(h => pname(h)).join(', ')}` : `hands over ${T.prov.length} provinces (${T.prov.slice(0, 2).map(h => pname(h)).join(', ')} and ${T.prov.length - 2} more)`);
    if (T.cash) a.push(T.days > 1 ? `pays ${moneyS(T.cash)} in ${T.days} daily payments of ${moneyS(Math.floor(T.cash / T.days))}` : `pays ${moneyS(T.cash)} at once`);
    if (T.demil) a.push(`stands down for ${T.demil} day${T.demil > 1 ? 's' : ''} (no new wars)`);
    return a.join('; '); }
  function termsApply(W, g, t, T) { const G = W.A[g], K = W.A[t]; if (!G || !K || !T) return ''; const done = [];
    const got = []; for (const h of T.prov || []) { if (!W.OWN[h] || W.OWN[h].u !== g || +h === +G.cap || hexesOf(W, g).length <= 1) continue; if (landRoom(W, t) < 1) continue; /* the winner is at its land limit: this province stays where it is */ delete G.hexes[h]; xferDev(W, g, t, h, 0); if (G.outposts && G.outposts[h]) { G.outposts = { ...G.outposts }; delete G.outposts[h]; } if (G.spec && G.spec[h]) { const lv = G.spec[h]; G.spec = { ...G.spec }; delete G.spec[h]; K.spec = { ...(K.spec || {}), [h]: lv }; } K.hexes[h] = W.now; K.lastStand = 0; W.OWN[h] = { u: t, ts: W.now }; got.push(h); }
    if (got.length) { G.ptLast = { ...(G.ptLast || {}), [t]: W.now }; W._ss = null; done.push(`${got.length} province${got.length > 1 ? 's' : ''} handed over`); }
    if (T.cash > 0) { const per = Math.floor(T.cash / (T.days || 1)), first = Math.min(per, Math.max(0, Math.floor(G.cash || 0))); G.cash -= first; K.cash += first; const left = (T.days || 1) - 1;
      if (left > 0) G.repar = [...(G.repar || []), { to: t, amt: per, left, next: W.now + 24 * HOUR }].slice(-12); done.push(left > 0 ? `${moneyS(first)} paid now, ${left} more daily payment${left > 1 ? 's' : ''} of ${moneyS(per)}` : `${moneyS(first)} paid`); }
    if (T.demil) { G.demil = Math.max(G.demil || 0, W.now + T.demil * 24 * HOUR); done.push(`${G.name} stands down for ${T.demil} day${T.demil > 1 ? 's' : ''}`); }
    return done.join('; '); }
  function dip(W, u, kind, v, terms) {
    const me = W.A[u], them = has(W.A, v) ? W.A[v] : null; if (!me) fail('Found a nation first.'); if (!them || v === u) fail('Unknown nation.');
    const t = W.now;
    if (kind === 'war') {
      if (!W.cfg.war) fail('Warfare is currently disabled by the administrators.');
      if (them.overlord === u) fail(`${them.name} is your vassal. Release it first.`); if (me.overlord === v) fail(`You are ${them.name}'s vassal. Declare independence instead.`);
      if (rankOf(me.xp) < 2) fail('You must reach the rank of Mayor to declare war.');
      // Dec 5: brand-new leaders kept declaring war in their first minutes, which ended their own protection and usually their nation. The first hour is for building.
      if (!me.ai && me.created && W.now - me.created < NEWWAR_MIN * MIN) fail(`Your nation is less than an hour old. Build up first: you can declare war in ${fmtT(me.created + NEWWAR_MIN * MIN - W.now)}. Remember that declaring war also ends your new-nation protection.`);
      if (atWar(W, u, v)) fail('You are already at war.');
      if (!them.ai && them.vac > W.now) fail(`${them.name} is on vacation and cannot be attacked until they return.`);
      if (!them.ai && them.idle) fail(`${them.name}’s leader has been away for over a week, so its land is going back to unclaimed land. It cannot be attacked.`);
      if (!them.ai && !them.protOff && W.now - them.created < W.cfg.protectH * HOUR && !(them.out || []).some(e => e.type === 'battle') && !hitRecently(W, u, v)) fail(`${them.name} is under new-nation protection for another ${fmtT(them.created + W.cfg.protectH * HOUR - W.now)}. You can declare war once it ends.`); // protection also ends early if they attack someone
      if (W.m.truce) fail('A World Council truce is in force: no new wars may be declared until it ends.');
      if ((me.demil || 0) > W.now) fail(`You agreed to stand down in a peace treaty: you cannot declare a new war for another ${fmtT(me.demil - W.now)}.`);
      let brk = false; { const pt = peaceSince(W, u, v); if (pt && W.now - pt < tq(W, PEACE_H * HOUR)) { if (me.ai) fail(`You signed a peace treaty with ${them.name} ${fmtT(W.now - pt)} ago.`); brk = true; } }
      if (sameBloc(W, u, v)) fail(`${them.name} is in your alliance. Leave the alliance or remove them before declaring war.`);
      if (!me.ai && !me.protOff && W.now - me.created < W.cfg.protectH * HOUR) { me.protOff = W.now; log(me, 'You declared war, so your new-nation protection has ended: other nations can now attack you.', W); note(W, u, 'war', '🛡 Your new-nation protection has ended because you declared war. Other nations can now declare war on you and attack.'); } // Dec 5: a protected nation that starts a war loses its protection
      breakRoute(W, u, v, 'war'); setRel(me, v, 'war', t); setRel(me, v, 'unally', t); setRel(me, v, 'untrade', t); me.rel[v].fair = score(W, v) >= score(W, u) * .4 ? 1 : 0;
      if (brk) { setRel(me, v, 'brk', W.now + tq(W, TREATY_BREAK.h * HOUR)); news(W, u, `${me.name} has broken its peace treaty with ${them.name} and declared war.`); log(me, `You broke your peace treaty with ${them.name}. This war costs ${TREATY_BREAK.x}× the usual upkeep for the next ${TREATY_BREAK.h} hour.`, W); log(them, `${me.name} broke its peace treaty and declared war on you.`, W); note(W, v, 'war', `${me.name} broke your peace treaty and declared war on you!`); }
      else { news(W, u, `${me.name} has declared war on ${them.name}.`); log(them, `${me.name} has declared war on you.`, W); note(W, v, 'war', `${me.name} has declared war on you!`); }
      if (W.cfg.conquest && !them.ai && Object.keys(them.hexes || {}).length === 1) { const hrs = W.cfg.lastStandH ?? 24; log(them, `You hold only your capital. ${me.name} can besiege it in ${hrs} hours — make peace, rally allies, fortify or expand.`, W); note(W, v, 'attack', `LAST STAND: ${me.name} can besiege your capital in ${hrs} hours.`); }
    } else if (kind === 'noally' || kind === 'notrade' || kind === 'nopeace') {
      // decline a proposal another nation made to you
      const what = kind.slice(2), R_ = R(W, v, u);
      if (what === 'peace') { if (!atWar(W, u, v) || !((R_.peace || 0) > warSince(W, u, v))) fail('There is no peace offer to decline.'); setRel(them, u, 'peace', 0); talksClear(them, u); if (them.pterms && them.pterms[u]) { them.pterms = { ...them.pterms }; delete them.pterms[u]; } }
      else { if (!offered(W, v, u, what)) fail(`There is no ${what === 'ally' ? 'alliance' : 'trade'} proposal to decline.`); setRel(me, v, 'un' + what, t); }
      const label = { ally: 'alliance proposal', trade: 'trade agreement', peace: 'peace offer' }[what];
      note(W, v, 'diplo', `${me.name} declined your ${label}.`); log(me, `Declined ${them.name}'s ${label}.`, W); log(them, `${me.name} declined your ${label}.`, W);
      touch(W, u, v); return { msg: `You declined ${them.name}'s ${label}.` };
    } else if (kind === 'unpeace') {
      // Dec 4: take back a peace offer you made, before they accept it
      if (!atWar(W, u, v) || !((R(W, u, v).peace || 0) > warSince(W, u, v))) fail(`You have no open peace offer to ${them.name}.`);
      setRel(me, v, 'peace', 0); talksClear(me, v); if (me.pterms && me.pterms[v]) { me.pterms = { ...me.pterms }; delete me.pterms[v]; } log(me, `You withdrew your peace offer to ${them.name}.`, W); log(them, `${me.name} withdrew its peace offer.`, W); note(W, v, 'diplo', `${me.name} withdrew its peace offer.`);
      touch(W, u, v); return { msg: `Peace offer to ${them.name} withdrawn.` };
    } else if (kind === 'peace') {
      if (!atWar(W, u, v)) fail('You are not at war with them.');
      if ((R(W, u, v).peace || 0) > warSince(W, u, v)) fail(`You have already offered peace to ${them.name}. Waiting for their answer.`);
      const T = termsClean(W, u, terms), D = demClean(W, v, terms && terms.dem);
      if (D && them.ai) fail('AI nations do not negotiate: offer plain peace or terms of your own.');
      if (D && W.now - warSince(W, u, v) < HOUR) fail(`Demands can be made once the war has lasted an hour (${fmtT(HOUR - (W.now - warSince(W, u, v)))} to go).`);
      if (D && D.prov.length && ((them.ptLast || {})[u] || 0) > W.now - TERMS.provGapH * HOUR) fail(`${them.name} handed you provinces in a treaty less than ${TERMS.provGapH / 24} days ago. Ask for money or a stand-down instead.`);
      // Dec 5 audit: terms cannot be used to pass land between friends through a staged war. The war must be at least an hour old, and one nation can hand provinces to the same nation only once every 3 days.
      if (T && atWar(W, u, v) && !((them.rel[u] || {}).peace > warSince(W, u, v))) { if (W.cfg && W.cfg.terms === false) fail('Peace terms are switched off right now. You can still offer plain peace.');
        if (W.now - warSince(W, u, v) < HOUR) fail(`Peace terms can be offered once the war has lasted an hour (${fmtT(HOUR - (W.now - warSince(W, u, v)))} to go). You can offer plain peace now.`);
        if (T.prov.length && ((me.ptLast || {})[v] || 0) > W.now - TERMS.provGapH * HOUR) fail(`You handed provinces to ${them.name} in a treaty less than ${TERMS.provGapH / 24} days ago. You can offer money or a stand-down now, or provinces again in ${fmtT(me.ptLast[v] + TERMS.provGapH * HOUR - W.now)}.`); }
      setRel(me, v, 'peace', t);
      if (!atWar(W, u, v)) { const T2 = them.pterms && them.pterms[u], D2 = them.pdem && them.pdem[u]; let got = ''; if (T2) { got = termsApply(W, v, u, T2); them.pterms = { ...them.pterms }; delete them.pterms[u]; } if (D2) { const g2 = termsApply(W, u, v, D2); if (g2) got = got ? got + '; ' + g2 : g2; } talksClear(me, v); talksClear(them, u); if (me.pterms && me.pterms[v]) { me.pterms = { ...me.pterms }; delete me.pterms[v]; }
        news(W, u, `${me.name} and ${them.name} signed a peace treaty.${got ? ` Terms: ${got}.` : ''}`); if (got) { log(me, `Peace with ${them.name}. Terms: ${got}.`, W); log(them, `Peace with ${me.name}. Terms: ${got}.`, W); } note(W, v, 'diplo', `${me.name} accepted peace. The war is over.${got ? ` Terms: ${got}.` : ''}`); }
      else { me.pterms = { ...(me.pterms || {}) }; if (T) me.pterms[v] = T; else delete me.pterms[v]; me.pdem = { ...(me.pdem || {}) }; if (D) me.pdem[v] = D; else delete me.pdem[v]; const tx = (T ? ` Terms offered: ${me.name} ${termsTxt(T)}.` : '') + (D ? ` In return ${them.name} ${termsTxt(D)}.` : ''); log(me, `Peace offered to ${them.name}.${tx}`, W); log(them, `${me.name} is offering peace.${tx}`, W); note(W, v, 'diplo', `${me.name} is offering peace.${T ? ' They offer: ' + termsTxt(T) + '.' : ''}${D ? ' They ask that you ' + termsTxt(D).replace(/^hands/, 'hand').replace(/^pays/, 'pay').replace(/^stands/, 'stand').replace(/; hands/g, '; hand').replace(/; pays/g, '; pay').replace(/; stands/g, '; stand') + '.' : ''}`); }
    } else if (kind === 'pcounter') {
      // Dec 6: PEACE TALKS: answer a peace offer with a counteroffer of your own (what you give and what you ask for). It stands for 15 minutes.
      if (!atWar(W, u, v) || !((R(W, v, u).peace || 0) > warSince(W, u, v))) fail(`${them.name} has no peace offer on the table to answer.`); if (them.ai) fail('AI nations do not negotiate.');
      if (W.now - warSince(W, u, v) < HOUR) fail(`Counteroffers can be made once the war has lasted an hour (${fmtT(HOUR - (W.now - warSince(W, u, v)))} to go).`); if (W.cfg && W.cfg.terms === false) fail('Peace terms are switched off right now.');
      const T = termsClean(W, u, terms), D = demClean(W, v, terms && terms.dem); if (!T && !D) fail('Put something in your counteroffer: what you give, what you ask for, or both. To end the war as it stands, accept their offer.');
      if (T && T.prov.length && ((me.ptLast || {})[v] || 0) > W.now - TERMS.provGapH * HOUR) fail(`You handed provinces to ${them.name} less than ${TERMS.provGapH / 24} days ago.`);
      if (D && D.prov.length && ((them.ptLast || {})[u] || 0) > W.now - TERMS.provGapH * HOUR) fail(`${them.name} handed you provinces less than ${TERMS.provGapH / 24} days ago.`);
      const rnd = ((them.prnd || {})[u] || 1) + 1; if (rnd > TALKS.rounds) fail(`These talks have gone ${TALKS.rounds} rounds. Accept their offer, decline it, or keep fighting.`);
      setRel(them, u, 'peace', 0); talksClear(them, u); if (them.pterms && them.pterms[u]) { them.pterms = { ...them.pterms }; delete them.pterms[u]; }
      setRel(me, v, 'peace', t); me.pterms = { ...(me.pterms || {}) }; if (T) me.pterms[v] = T; else delete me.pterms[v]; me.pdem = { ...(me.pdem || {}) }; if (D) me.pdem[v] = D; else delete me.pdem[v];
      me.pctr = { ...(me.pctr || {}), [v]: W.now }; me.prnd = { ...(me.prnd || {}), [v]: rnd };
      const tx = [T ? `${me.name} ${termsTxt(T)}` : '', D ? `${them.name} ${termsTxt(D)}` : ''].filter(Boolean).join(', and ');
      log(me, `Counteroffer sent to ${them.name} (round ${rnd}): ${tx}.`, W); log(them, `${me.name} answered your peace offer with a counteroffer (round ${rnd}): ${tx}.`, W);
      note(W, v, 'diplo', `🕊 ${me.name} sent a counteroffer: ${tx}. You have ${TALKS.min} minutes to accept, counter or decline, or the talks break down.`); touch(W, u, v); return { msg: `Counteroffer sent to ${them.name}. They have ${TALKS.min} minutes to answer.` };
    } else if (kind === 'ally') {
      if (atWar(W, u, v)) fail('Make peace first.');
      if (pact(W, u, v, 'ally')) fail(`You are already allied with ${them.name}.`);
      if (rogue(W, me) !== rogue(W, them)) fail(rogue(W, me) ? 'No nation will ally with a rogue state.' : `${them.name} is a rogue state. No alliance is possible.`);
      if (offered(W, u, v, 'ally')) fail(`You have already proposed a defense pact to ${them.name}. Waiting for their answer.`);
      if (allyCapOn(W) && !sameBloc(W, u, v)) { const mine = outPacts(W, u).length, theirs = outPacts(W, v).length;
        if (mine >= ALLYCAP.out) fail(`You already hold ${mine} defense pact${mine === 1 ? '' : 's'} outside your Alliance, and the limit is ${ALLYCAP.out}. End one first${me.bloc ? `, or invite ${them.name} into your Alliance` : ''}.`);
        if (theirs >= ALLYCAP.out) fail(`${them.name} already holds ${theirs} defense pact${theirs === 1 ? '' : 's'} outside its Alliance, and the limit is ${ALLYCAP.out}.`);
        const f1 = sideOf(W, u).find(f => atWar(W, f, v)); if (f1) fail(`${them.name} is at war with ${W.A[f1].name}, who is on your side. You cannot back both sides of a war.`);
        const f2 = sideOf(W, v).find(f => atWar(W, f, u)); if (f2) fail(`You are at war with ${W.A[f2].name}, who is on ${them.name}'s side. Make peace first.`); }
      setRel(me, v, 'ally', t);
      if (pact(W, u, v, 'ally')) { news(W, u, `${me.name} and ${them.name} signed a defense pact.`); note(W, v, 'diplo', `${me.name} accepted your defense pact.`); note(W, u, 'diplo', `Defense pact with ${them.name} signed.`); }
      else { log(me, `Defense pact proposed to ${them.name}.`, W); log(them, `${me.name} proposes a defense pact.`, W); note(W, v, 'diplo', `${me.name} proposes a defense pact.`); }
    } else if (kind === 'unally') { if (!pact(W, u, v, 'ally') && !offered(W, u, v, 'ally')) fail('There is no defense pact to end.'); setRel(me, v, 'unally', t); news(W, u, `${me.name} ended its defense pact with ${them.name}.`); note(W, v, 'diplo', `${me.name} ended your defense pact.`); }
    else if (kind === 'trade') {
      if (atWar(W, u, v)) fail('Make peace first.');
      if (sanctioned(me)) fail('No nation will sign trade agreements with you while you are under sanctions.');
      if (rogue(W, me) || rogue(W, them)) fail(rogue(W, me) ? 'No nation will trade with a rogue state.' : `${them.name} is a rogue state under international embargo.`);
      if (embargoed(W, me)) fail('You are under a World Council embargo.');
      if (pact(W, u, v, 'trade')) fail(`You already have a trade agreement with ${them.name}.`);
      if (offered(W, u, v, 'trade')) fail(`You have already proposed a trade agreement to ${them.name}. Waiting for their answer.`);
      if (pact(W, u, v, 'ally')) fail(`You are allies with ${them.name}, so you already trade automatically.`);
      setRel(me, v, 'trade', t);
      if (pact(W, u, v, 'trade')) { news(W, u, `${me.name} and ${them.name} signed a trade agreement.`); note(W, v, 'diplo', `${me.name} accepted your trade agreement.`); note(W, u, 'diplo', `Trade agreement with ${them.name} signed.`); }
      else { log(me, `Trade agreement proposed to ${them.name}.`, W); log(them, `${me.name} proposes a trade agreement.`, W); note(W, v, 'diplo', `${me.name} proposes a trade agreement.`); }
    } else if (kind === 'untrade') { if (!pact(W, u, v, 'trade') && !offered(W, u, v, 'trade')) fail('There is no trade agreement to cancel.'); breakRoute(W, u, v, 'cancel'); setRel(me, v, 'untrade', t); log(me, `Trade agreement with ${them.name} cancelled.`, W); log(them, `${me.name} cancelled your trade agreement.`, W); note(W, v, 'diplo', `${me.name} cancelled your trade agreement.`); }
    else fail('Unknown action.');
    touch(W, u, v); return { msg: 'Done.' };
  }

  function aid(W, u, v, amt) {
    const me = W.A[u], them = has(W.A, v) ? W.A[v] : null; if (!me) fail('Found a nation first.'); if (!them || v === u) fail('Unknown nation.');
    const a = { cash: Math.max(0, Math.floor(Number(amt.cash) || 0)) }; for (const r in RES) a[r] = Math.max(0, Math.floor(Number(amt[r]) || 0));
    if (rogue(W, me)) fail('Rogue states cannot send aid.'); if (rogue(W, them)) fail(`${them.name} is a rogue state under international embargo. Aid is not allowed.`);
    if (a.cash > 1e13 || Object.keys(RES).some(r => a[r] > 1e9)) fail('Amount too large.');
    if (!a.cash && !Object.keys(RES).some(r => a[r])) fail('Enter an amount.');
    if (a.cash > me.cash) fail('Insufficient funds.'); for (const r in RES) if (a[r] > me.res[r]) fail('Not enough ' + r + '.');
    me.cash -= a.cash; them.cash += a.cash; for (const r in RES) { me.res[r] -= a[r]; them.res[r] += a[r]; }
    const txt = [a.cash ? money(a.cash) : '', ...Object.keys(RES).filter(r => a[r]).map(r => `${num(a[r])} ${rName(r)}`)].filter(Boolean).join(', ');
    pushOut(W, u, { type: 'aid', to: v, ...a }); log(them, `${me.name} sent you aid: ${txt}.`, W); note(W, v, 'diplo', `${me.name} sent you aid: ${txt}.`); news(W, u, `${me.name} sent aid to ${them.name}.`);
    // XP only for real help: aid worth at least $1M, and once per receiving nation per hour (so $1 gifts can't be spammed for rank)
    { const val = a.cash + Object.keys(RES).reduce((t, r) => t + a[r] * RES[r].p, 0); if (val >= 1e6) xpOnce(W, u, 'aid_' + v, HOUR, 5); if (val >= 1e6 && !them.ai) { me.tally = me.tally || {}; me.tally.aidV = (me.tally.aidV || 0) + val; } }
    const val = a.cash + Object.keys(RES).reduce((t, r) => t + a[r] * RES[r].p, 0), need = aidMissionMin(me), mi = ((missionsFor(W, u) || {}).list || []).find(m => m && m.k === 'aid' && !m.done);
    touch(W, u, v); return { msg: `Aid sent: ${txt}.${mi && val < need ? ` (Aid worth at least ${moneyS(need)} counts for your daily mission.)` : ''}`, amount: a, val };
  }

  // a nation's recent market orders: everything from the last 6 hours counts toward its price pressure. Old orders are merged, never dropped,
  // so trading many times can't push a big earlier order out of the count (that used to let a buy-then-sell come out ahead)
  function pushTrade(W, n, r, q) { const since = W.now - 6 * HOUR; let L = [{ t: W.now, r, q }, ...(n.trades || [])].filter(t => t.t > since);
    if (L.length > 40) { const keep = L.slice(0, 30), old = L.slice(30), m = {}; for (const t of old) { const x = m[t.r] || (m[t.r] = { t: t.t, r: t.r, q: 0 }); x.q += t.q; x.t = Math.max(x.t, t.t); } L = [...keep, ...Object.values(m).filter(x => x.q)]; }
    n.trades = L; }
  function market(W, u, r, q, buy, emer) {
    const me = W.A[u]; if (!me) fail('Found a nation first.'); if (!has(RES, r)) fail('Unknown commodity.');
    if (embargoed(W, me)) fail('You are under a World Council embargo and cannot trade on the world market.');
    if ((me.blockade || 0) > W.now) fail(`Enemy warships are blockading your ports: no market trade for ${fmtT(me.blockade - W.now)}.`);
    if (cyberOn(W, me, 'market')) fail(`💻 Hackers have taken your market systems offline: trading is back in ${fmtT(me.cyb.market - W.now)}.`);
    if (rogue(W, me) && !NOADM) fail('Your nation is a rogue state under a full international embargo. The world market is closed to you.'); // in a season a rogue state can still use the market, at the worse prices every sanctioned nation pays
    q = Math.floor(Number(String(q).replace(/[,\s_]/g, ''))); if (!(q > 0)) fail('Enter an amount above zero.'); if (q > 1e9 && !(buy && emer)) fail('One order can move at most 1,000,000,000 at a time.'); // Dec 7: was 1,000,000; big orders already cost more per unit (orderMult), and the market's stock and room still limit them // an emergency import is capped by what the nation needs, not by the order size
    const s = spreads(W, u), base = RES[r].p * (W.m.price[r] || 1); let msg;
    if (buy && !emer && storeOn(W) && STORE.res.includes(r)) { const room = storeRoom(W, u, r); if (!room) fail(`Your warehouses are full of ${rName(r)} (${num(storeCaps(W, u)[r])}). Build more warehouse levels on the Development page to store more.`); if (q > room) fail(`Your warehouses only have room for ${num(room)} more ${rName(r)}.`); }
    if (buy && r === 'mun' && q > munRoom(me)) fail(munRoom(me) ? `Your depots only have room for ${num(munRoom(me))} more munitions.` : `Your depots are full (${num(MUN.cap(me))} munitions).`);
    if (buy && emer) { if (!mkOn(W) || r !== 'food') fail('Emergency imports are only for food while the world market has limited stock.'); const room = emerRoom(W, u); if (!room) fail(`Emergency food is only for a nation about to run out: it unlocks when your food would last less than ${MKT.emerLow} hours.`);
      q = Math.min(q, room); const cost = Math.round(emerUnit(W, u) * q); if (cost > me.cash) fail(`That emergency import costs ${money(cost)}.`); me.cash -= cost; me.res.food += q; me.imp = (me.imp || 0) + cost; msg = `Emergency import: ${num(q)} food for ${money(cost)} (three times the normal price).`; }
    else if (buy) { if (mkOn(W)) { const st = Math.floor(mkStock(W, r)), left = mkLeft(W, u, r);
        if (st <= 0) fail(`The world market has no ${rName(r)} left. Suppliers restock it every 10 minutes${r === 'food' && emerRoom(W, u) ? ', and you can use an emergency food import now' : ''}.`);
        if (q > st) fail(`The world market only has ${num(st)} ${rName(r)} in stock.`);
        if (!left) fail(`You have reached your import limit for ${rName(r)} (${num(mkLimit(W, u, r))} every 24 hours). It frees up as the day passes.`);
        if (q > left) fail(`You can import ${num(left)} more ${rName(r)} in the next 24 hours.`); }
      const cost = Math.round(base * orderMult(W, u, r, q) * s.buy * q); if (cost > me.cash) fail(`That order costs ${money(cost)}.`); me.cash -= cost; me.res[r] += q; me.imp = (me.imp || 0) + cost; pushTrade(W, me, r, q); if (mkOn(W)) { W.MK.stock[r] = Math.max(0, mkStock(W, r) - q); mkNoteBuy(W, me, r, q); W.mkch = W.mkch || 1; } msg = `Imported ${num(q)} ${rName(r)} for ${money(cost)}.`; }
    else { if (q > me.res[r]) fail('You do not have that much.'); if (mkOn(W)) { const room = mkRoomSell(W, r); if (!room) fail(`The world market is full of ${rName(r)} and is not buying right now.`); if (q > room) fail(`The world market can take at most ${num(room)} more ${rName(r)} right now.`); } const got = Math.round(base * orderMult(W, u, r, -q) * s.sell * q); me.cash += got; me.rev = (me.rev || 0) + got; me.res[r] -= q; me.exp = (me.exp || 0) + got; pushTrade(W, me, r, -q); if (mkOn(W)) { W.MK.stock[r] = mkStock(W, r) + q; W.mkch = W.mkch || 1; } msg = `Exported ${num(q)} ${rName(r)} for ${money(got)}.`; }
    log(me, msg, W); if (base * q >= 1e5) xpOnce(W, u, 'mkt', 5 * MIN, 2); touch(W, u); return { msg };
  }

  // AUTO-BUY ORDERS: "when my food falls below X, buy Y on the world market", checked every 10 minutes, online or not.
  // An order only fills when the nation can pay for it outright (it never borrows), at the normal market price and fees,
  // and never above the leader's optional price limit. Munitions only fill up to the free depot space.
  const AUTOBUY = { maxQ: 1e6, maxBelow: 1e8, everyMs: TICK, warnH: 6 };
  function setAutoBuy(W, u, c) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); const r = String(c.r || ''); if (!has(RES, r)) fail('Unknown commodity.');
    n.auto = n.auto || {};
    if (c.off) { delete n.auto[r]; touch(W, u); return { msg: `Auto-buy for ${rName(r)} switched off.` }; }
    const below = Math.floor(Number(c.below)), q = Math.floor(Number(c.q)), maxp = c.maxp === '' || c.maxp == null ? 0 : Math.round(Number(c.maxp));
    if (!(below > 0) || below > AUTOBUY.maxBelow) fail('Enter the level to buy at (more than 0).');
    if (!(q > 0) || q > AUTOBUY.maxQ) fail(`Enter how much to buy each time (1 to ${num(AUTOBUY.maxQ)}).`);
    if (!(maxp >= 0) || maxp > 1e7) fail('Enter a sensible price limit, or leave it empty.');
    n.auto[r] = { below, q, maxp, t: W.now }; touch(W, u);
    return { msg: `Auto-buy set: when ${rName(r)} falls below ${num(below)}, buy ${num(q)}${maxp ? ` (at most ${money(maxp)} each)` : ''}.` };
  }
  // EXPORT CONTRACTS (Dec 9): a standing deal with overseas buyers for a nation's surplus. Every 10 minutes it sells a fixed amount at a guaranteed price,
  // half the normal reference price, whatever the world market is doing (it does not go through the market, so a full market cannot stop it and it does not push
  // market prices down). It only sells what is above the reserve the leader sets, never more than the nation makes in that time, and all contracts together bring
  // in at most XC.capTick of one tax collection per 10 minutes. Paused by embargoes, blockades and rogue status.
  const XC = { px: .5, capTick: .02, maxQ: 1e7, res: ['food', 'oil', 'steel', 'goods'] };
  function setXc(W, u, c) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const r = String(c.r || ''); if (!XC.res.includes(r)) fail('Export contracts are for food, oil, steel and goods.'); n.xc = n.xc || {};
    if (c.off) { delete n.xc[r]; touch(W, u); return { msg: `Export contract for ${rName(r)} ended.` }; }
    const q = Math.floor(Number(c.q)), keep = Math.max(0, Math.floor(Number(c.keep) || 0)); if (!(q > 0) || q > XC.maxQ) fail(`Enter how much to sell each hour (1 to ${num(XC.maxQ)}).`); if (keep > 1e10) fail('Enter a sensible reserve.');
    const old = n.xc[r] || {}; n.xc[r] = { q, keep, t: W.now, sold: old.sold || 0, got: old.got || 0 }; touch(W, u);
    return { msg: `Export contract signed: up to ${num(q)} ${rName(r)} an hour at ${money(RES[r].p * XC.px)} each, keeping ${num(keep)} in reserve.` }; }
  function xcTick(W, u) { const n = W.A[u]; if (!n || !n.xc || n.ai) return false; const ks = Object.keys(n.xc).filter(r => XC.res.includes(r)); if (!ks.length) return false;
    if (n.xcT && W.now - n.xcT < TICK) return false; n.xcT = W.now; const why = embargoed(W, n) ? 'a World Council embargo' : (n.blockade || 0) > W.now ? 'a blockade of your ports' : rogue(W, n) ? 'rogue status' : null;
    let left = Math.max(0, taxIncome(W, u) * XC.capTick), ch = false; const pr = production(W, u);
    for (const r of ks) { const o = n.xc[r]; if (why) { if (o.fail !== why) { o.fail = why; ch = true; } continue; } if (o.fail) { delete o.fail; ch = true; }
      const px = RES[r].p * XC.px; let q = Math.min(Math.floor(o.q / 6), Math.floor((n.res[r] || 0) - o.keep), Math.max(0, Math.floor(pr[r] || 0)), Math.floor(left / px)); if (!(q > 0)) continue;
      const got = Math.round(q * px); n.res[r] -= q; n.cash += got; n.rev = (n.rev || 0) + got; n.exp = (n.exp || 0) + got; left -= got; o.sold = (o.sold || 0) + q; o.got = (o.got || 0) + got; o.last = { t: W.now, q, got }; ch = true; }
    return ch; }
  const autoUnit = (W, u, r, q) => { const s = spreads(W, u); return RES[r].p * (W.m.price[r] || 1) * orderMult(W, u, r, q) * s.buy; };
  function autoBuyTick(W, u) {
    const n = W.A[u]; if (!n || !n.auto || n.ai) return false; const ks = Object.keys(n.auto).filter(r => has(RES, r)); if (!ks.length) return false;
    if (n.autoT && W.now - n.autoT < AUTOBUY.everyMs) return false; n.autoT = W.now; let ch = false;
    for (const r of ks) {
      const o = n.auto[r]; if ((n.res[r] || 0) >= o.below) continue;
      let q = o.q; if (r === 'mun') q = Math.min(q, munRoom(n)); if (storeOn(W) && STORE.res.includes(r)) { q = Math.min(q, storeRoom(W, u, r)); if (q <= 0) continue; } let emer = false; // never buy what the warehouses cannot hold
      if (mkOn(W) && q > 0) { const room = Math.min(Math.floor(mkStock(W, r)), mkLeft(W, u, r)); if (room < q) { if (r === 'food' && emerRoom(W, u)) { emer = true; q = Math.min(q, emerRoom(W, u)); } else if (room > 0) q = room; else { o.fail = mkStock(W, r) < 1 ? 'the world market is out of stock' : 'you reached your 24-hour import limit'; o.failT = W.now; if (!o.warnT || W.now - o.warnT > AUTOBUY.warnH * HOUR) { o.warnT = W.now; note(W, u, 'economy', `🛒 Auto-buy couldn't restock ${rName(r)}: ${o.fail}.`); log(n, `Auto-buy skipped for ${rName(r)}: ${o.fail}.`, W); } ch = true; continue; } } }
      const why = q <= 0 ? 'your depots are full' : embargoed(W, n) ? 'a World Council embargo closes the world market to you' : (n.blockade || 0) > W.now ? 'enemy warships are blockading your ports' : rogue(W, n) ? 'rogue states are shut out of the world market' : null;
      let cost = 0, unit = 0; if (!why) { unit = emer ? emerUnit(W, u) : autoUnit(W, u, r, q); cost = Math.round(unit * q); }
      const why2 = why || (o.maxp && unit > o.maxp ? `the price (${money(Math.round(unit))} each) is above your limit of ${money(o.maxp)}` : cost > Math.max(0, n.cash) ? `you need ${money(cost)} and have ${money(Math.max(0, Math.floor(n.cash)))}` : null);
      if (why2) { o.fail = why2; o.failT = W.now; if (!o.warnT || W.now - o.warnT > AUTOBUY.warnH * HOUR) { o.warnT = W.now; note(W, u, 'economy', `🛒 Auto-buy couldn't restock ${rName(r)}: ${why2}.`); log(n, `Auto-buy skipped for ${rName(r)}: ${why2}.`, W); } ch = true; continue; }
      n.cash -= cost; n.res[r] = (n.res[r] || 0) + q; n.imp = (n.imp || 0) + cost; if (!emer) pushTrade(W, n, r, q); if (mkOn(W) && !emer) { W.MK.stock[r] = Math.max(0, mkStock(W, r) - q); mkNoteBuy(W, n, r, q); W.mkch = W.mkch || 1; }
      o.last = { t: W.now, q, cost, emer }; delete o.fail; delete o.warnT;
      log(n, `🛒 Auto-buy: imported ${num(q)} ${rName(r)} for ${money(cost)} (stock had fallen below ${num(o.below)}).`, W); ch = true;
    }
    if (ch) touch(W, u); return ch;
  }
  function setTax(W, u, t) { const n = W.A[u]; if (!n) fail('Found a nation first.'); t = Math.round(Number(t)); if (!(t >= 5 && t <= 50)) fail('Tax must be between 5% and 50%.'); const cur = effTax(W, n); if (t > cur) { if (!(n.taxUp && t === n.tax)) n.taxUp = { from: cur, at: W.now }; /* Dec 8: saving the same rate again keeps the raise's timer running */ } else delete n.taxUp; n.tax = t; touch(W, u); return { msg: `Tax rate set to ${t}%.${t > cur ? ` A higher rate takes ${TAX_RAISE_MIN} minutes to reach your tax collections.` : ''}` }; }
  function setBudget(W, u, b) {
    const n = W.A[u]; if (!n) fail('Found a nation first.');
    const spend = Math.round(Number(b.spend)); if (!(spend >= 5 && spend <= 40)) fail('Government spending must be between 5% and 40% of GDP.');
    const parts = ['mil', 'health', 'edu', 'infra'].map(k => Math.max(0, Number(b[k]) || 0)); const sum = parts.reduce((a, c) => a + c, 0); if (!(sum > 0)) fail('Allocate the budget.');
    const nb = { spend }; ['mil', 'health', 'edu', 'infra'].forEach((k, i) => nb[k] = Math.round(parts[i] / sum * 1000) / 10);
    n.budget = nb; touch(W, u); return { msg: 'Budget approved.' };
  }
  function bonds(W, u, amt, repay) {
    const n = W.A[u]; if (!n) fail('Found a nation first.');
    amt = Math.floor(Number(amt)); if (!(amt > 0)) fail('Enter an amount.');
    if (!repay && amt > 1e13) fail('That is more than lenders will ever buy. Try a smaller amount.');
    if (repay) { if (!(n.debt > 0)) fail('You have no debt to repay.'); if (amt > n.debt) amt = n.debt; /* typing more than you owe just repays it all */ if (amt > n.cash) fail('You do not have that much cash.'); n.cash -= amt; n.debt -= amt; if (n.debt < 1) n.debt = 0; /* no leftover cents that can never be repaid */ log(n, `Repaid ${money(amt)} of national debt.`, W); touch(W, u); return { msg: `Repaid ${money(amt)}. Debt is now ${moneyS(n.debt)}.` }; }
    if (defaultedRecently(W, n)) fail(`No one will lend to you for ${CREDIT.defaultH} hours after a default.`);
    { const rt = rating(W, n), mb = maxBorrow(n, W); if (!CREDIT.cap[rt]) fail(`With a ${rt} credit rating, no lender will buy your bonds. Repay debt to improve your rating.`); if (amt > mb) fail(mb > 0 ? `With a ${rt} credit rating, lenders will only lend up to ${money(mb)} more (${Math.round(CREDIT.cap[rt] * 100)}% of GDP in total).` : `With a ${rt} credit rating, lenders won't lend more until your debt falls below ${Math.round(CREDIT.cap[rt] * 100)}% of GDP.`); }
    n.cash += amt; n.debt += amt; n.infl = clamp(n.infl + amt / Math.max(1, n.gdp) * 4, -2, 80);
    log(n, `Issued ${money(amt)} in government bonds at ${interestRate(W, n).toFixed(1)}% interest.`, W); touch(W, u);
    return { msg: `Bonds issued: +${money(amt)}. Interest rate ${interestRate(W, n).toFixed(1)}% per year.` };
  }
  function setGov(W, u, g) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!has(GOV, g)) fail('Unknown government.'); if (g === n.gov) fail('That is already your government.'); if (left(W, n, 'gov')) fail(`Your government can change again in ${fmtT(left(W, n, 'gov'))}.`); n.gov = g; n.stability = clamp(n.stability - 25, 0, 100); n.approval = clamp(n.approval - 10, 0, 100); n.cd.gov = W.now + tq(W, 6 * HOUR); n.nextElection = g === 'dem' ? W.now + tq(W, W.cfg.electionH * HOUR) : 0; n.campaign = 0; n.rig = 0; news(W, u, `${n.name} is now a ${GOV[g].n}.`); touch(W, u); return { msg: `You now govern a ${GOV[g].n}.` }; }

  const COVERT_ID = { any: .2, assassinate: .45 }; // chance a failed operation's agents are identified
  // skill operations are played as a mini-game: the start pays and starts the cooldown, the server scores the game (0 to 1),
  // and the result is then rolled with odds set mostly by that score (always between about 15% and 90%)
  const MGAME = { cdH: 2, feeF: .08, min: 250000, max: 1e8, need: .3, k: { heist: .5, cipher: .35, warplans: .6, assassinate: .75, missile: .65, capital: .45, border: .55, market: .5, atc: .65, bomb: .55, convoy: .6, signal: .45, supply: .5, spy: .5, satellite: .5, budget: .45, rescue: .65, tank: .6 }, ghost: .5, lvl: { easy: .6, medium: 1, hard: 1.5 }, xp: 8 };
  const mgPrize = (W, u, op, lvl) => Math.round(clamp(taxIncome(W, u) * (MGAME.k[op] || 0), MGAME.min, MGAME.max) * (MGAME.lvl[lvl] || 1) / 1000) * 1000;
  const mgFee = (W, u, op, lvl) => Math.round(mgPrize(W, u, op, lvl) * MGAME.feeF / 1000) * 1000;
  const mgWait = (W, u, op) => { const n = W.A[u]; return Math.max(0, ((n && n.mgT && n.mgT[op]) || 0) + tq(W, MGAME.cdH * HOUR) - W.now); };
  const mgShare = sk => sk < MGAME.need ? 0 : Math.min(1, (sk - MGAME.need) / .6);
  function mgCheck(W, u, op, v, lvl) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!MGAME.k[op]) fail('Unknown game.'); if (v != null) { if (!W.A[v]) fail('Choose a nation to challenge.'); if (v === u) fail('Choose another nation to challenge.'); } const w = mgWait(W, u, op); if (w > 0) fail(`You can play ${COVERT[op].n} for a prize again in ${fmtT(w)}. Practice is free any time.`);
    const fee = mgFee(W, u, op, lvl); if (n.cash < fee) fail(`The entry fee is ${money(fee)}.`); return fee; }
  function mgBegin(W, u, op, lvl, v, ghost) { const n = W.A[u]; const fee = mgCheck(W, u, op, v == null ? null : v, lvl); n.cash -= fee; if (ghost) { n.spent = (n.spent || 0) + fee; (n.mgT = n.mgT || {})[op] = W.now; touch(W, u); return { fee, prize: Math.round(mgPrize(W, u, op, lvl) * MGAME.ghost / 1000) * 1000 }; } n.spent = (n.spent || 0) + fee; (n.mgT = n.mgT || {})[op] = W.now; touch(W, u); return { fee, prize: mgPrize(W, u, op, lvl) }; }
  function mgPay(W, u, op, prize, sk, floor) { const n = W.A[u]; if (!n) return { won: 0, xp: 0 }; const f = Math.max(floor || 0, mgShare(sk)), won = Math.round(prize * f / 1000) * 1000, xp = Math.round(MGAME.xp * f); if (won > 0) { n.cash += won; n.rev = (n.rev || 0) + won; } if (xp > 0) gainXP(W, u, xp); log(n, won ? `${COVERT[op].n}: scored ${Math.round(sk * 100)} and won ${money(won)}.` : `${COVERT[op].n}: scored ${Math.round(sk * 100)}, not enough for a prize.`, W); touch(W, u); return { won, xp }; }
  function covertBegin(W, u, op, v) { if (COVERT[op] && COVERT[op].solo) fail('That is now a prize duel: challenge a nation from the Intelligence page.'); const o = COVERT[op]; if (!o || !o.skill) fail('Unknown operation.'); covertCheck(W, u, op, v, false); const me = W.A[u]; me.cash -= o.cost; me.cd.covert = W.now + tq(W, 20 * MIN); touch(W, u); return { ok: true }; }
  const TAP = { h: 1, hear: .5, drop: .35, warn: .5 };
  const covertCost = (W, u, op) => { const o = COVERT[op], c0 = o.inc && W.A[u] ? Math.max(o.cost, Math.round(pxInc(W, u) * o.inc / 1e6) * 1e6) : o.cost; return gp(W, W.A[u], c0, GDPPX.covert * Math.max(1, Math.min(8, o.cost / 150000))); };
  const covertLock = (W, u, op) => { const o = COVERT[op], n = W.A[u]; if (!o || !o.tier || !n) return ''; if ((n.tech || 0) < o.tech) return `${o.n} unlocks at tech ${o.tech} (you have ${Math.floor(n.tech || 0)}).`; if (rankOf(n.xp) < o.rank) return `${o.n} requires the rank of ${RANKS[o.rank][1]}.`; return ''; };
  function covertCheck(W, u, op, v, paid) {
    if (W.m && W.m.nospy && !paid) fail('A solar storm has knocked out communications: no covert operations can be launched until it passes.');
    const me = W.A[u], them = has(W.A, v) ? W.A[v] : null; if (!me) fail('Found a nation first.'); if (!them) fail('Unknown nation.');
    if ((them.wgz || 0) > W.now) fail(`${them.name} is away at war games and cannot be touched until they end.`);
    if (!has(COVERT, op)) fail('Unknown operation.'); const o = COVERT[op];
    if (v === u && op !== 'rig') fail('You cannot target yourself with that operation.');
    if (op === 'heist' && !((them.cash || 0) > 0)) fail(`${them.name}'s treasury is empty.`);
    if (op === 'assassinate' && !(them.gens || []).length) fail(`${them.name} has no generals to target.`);
    if (paid) return;
    if (left(W, me, 'covert')) fail(`Your agents are still on assignment: ${fmtT(left(W, me, 'covert'))}.`);
    if (me.spies < o.spies) fail(`This operation needs ${num(o.spies)} agents. You have ${me.spies}.`);
    if (me.cash < o.cost) fail(`This operation costs ${money(o.cost)}.`);
  }
  // the decoded message for "Intercept and decode": real intelligence about the target, written out in words
  function cipherIntel(W, v) { const n = W.A[v]; if (!n) return 'NOTHING TO REPORT';
    const big = x => { x = Math.round(x || 0); const W_ = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE']; const sp = s => String(s).split('').map(c => c === '.' ? 'POINT' : W_[+c]).join(' ');
      if (x >= 1e9) return sp((x / 1e9).toFixed(1).replace(/\.0$/, '')) + ' BILLION'; if (x >= 1e6) return sp((x / 1e6).toFixed(1).replace(/\.0$/, '')) + ' MILLION'; if (x >= 1e3) return sp(Math.round(x / 1e3)) + ' THOUSAND'; return sp(x); };
    const wars = Object.keys(n.rel || {}).filter(k => (n.rel[k] || {}).war && W.A[k]).map(k => W.A[k].name.toUpperCase()), last = (n.out || []).find(e => e.type === 'battle' && W.A[e.to]);
    const parts = [`TOP SECRET FROM ${String(n.name).toUpperCase()}`, `ARMY ${big(n.troops)}`, `TREASURY ${big(n.cash)} DOLLARS`, wars.length ? `AT WAR WITH ${wars.slice(0, 2).join(' AND ')}` : 'NO WARS', last ? `NEXT TARGET ${W.A[last.to].name.toUpperCase()}` : 'NO TARGET CHOSEN', n.warhead ? 'WARHEAD READY' : n.nuke ? 'NUCLEAR PROGRAM ACTIVE' : ''];
    return parts.filter(Boolean).join('. ').replace(/[^A-Z .]/g, '').replace(/ +/g, ' ').slice(0, 200) + '.'; }
  function covert(W, u, op, v, rng, opt) {
    opt = opt || {}; const sk = typeof opt.skill === 'number' ? Math.max(0, Math.min(1, opt.skill)) : null;
    if (W.m && W.m.nospy && !opt.paid) fail('A solar storm has knocked out communications: no covert operations can be launched until it passes.'); /* one already paid for and under way still finishes */
    if (COVERT[op] && COVERT[op].skill && !opt.paid) fail('This operation is played as a mini-game: launch it from the Intelligence page.');
    if (opt.paid) covertCheck(W, u, op, v, true);
    const me = W.A[u], them = has(W.A, v) ? W.A[v] : null; if (!me) fail('Found a nation first.'); if (!them) fail('Unknown nation.');
    if (!has(COVERT, op)) fail('Unknown operation.'); const o = COVERT[op];
    if (v === u && op !== 'rig') fail('You cannot target yourself with that operation.');
    if (op === 'rig' && them.gov !== 'dem') fail('That nation does not hold elections.');
    if (op === 'rebellion' && hexesOf(W, v).length < 3) fail('Separatists need a nation with at least 3 provinces.');
    if (op === 'assassinate' && !(them.gens || []).length) fail(`${them.name} has no generals to target.`);
    if (op === 'defect' && !(them.spies > 0)) fail(`${them.name} has no agents to turn.`);
    const tBloc = op === 'wiretap' ? Object.entries(W.B || {}).find(([, b]) => (b.members || []).includes(v)) : null;
    if (op === 'wiretap' && !tBloc) fail(`${them.name} is not in an alliance, so there is no alliance chat to bug.`);
    if (op === 'wiretap' && (tBloc[1].members || []).includes(u)) fail('That is your own alliance.');
    if (!opt.paid) { if (left(W, me, 'covert')) fail(`Your agents are still on assignment: ${fmtT(left(W, me, 'covert'))}.`);
      if (me.spies < o.spies) fail(`This operation needs ${num(o.spies)} agents. You have ${me.spies}.`);
      { const lk = covertLock(W, u, op); if (lk) fail(lk); } const cost_ = covertCost(W, u, op);
      if (me.cash < cost_) fail(`This operation costs ${money(cost_)}.`);
      me.cash -= cost_; me.spent = (me.spent || 0) + (o.tier ? cost_ : 0); me.cd.covert = W.now + tq(W, 20 * MIN); }
    const frame = op !== 'falseflag' && me.frame && me.frame.until > W.now && me.frame.as !== v && W.A[me.frame.as] ? me.frame.as : null; if (op !== 'falseflag' && me.frame) delete me.frame; // a false flag covers only your next operation
    const self = v === u;
    const p = self ? .7 : clamp(.5 + (me.spies - (them.spies || 0) * .6) * .03 + (me.tech - them.tech) * .02 - them.fort * .01 + ((them.laws || []).includes('censorship') ? .1 : 0) - UPG.lvl.list.ci.succ * lvlL(them, 'ci'), .1, .9);
    const pS = sk == null ? null : clamp(.15 + .7 * sk + (p - .5) * .3, .1, .92) * (op === 'assassinate' ? .9 : 1); // a mini-game: the player's score sets most of the odds
    const ok = opt.force != null ? !!opt.force : rng() < (pS != null ? pS : op === 'assassinate' ? p * .7 : p); let msg; // assassinations are harder to pull off
    if (ok) {
      if (op === 'steal') { if (them.tech > me.tech) { me.tech++; msg = `Your agents stole research from ${them.name}. Tech level ${me.tech}.`; } else { me.cash += o.cost * .5; msg = `Your agents infiltrated ${them.name} but found nothing more advanced than your own research.`; } log(them, 'Security services suspect a data breach at a research institute.', W); }
      else if (op === 'sabotage') { for (const r in RES) them.res[r] = Math.round(them.res[r] * (1 - .2 * storeKeep(them))); if (them.infra > 0 && rng() < .5) them.infra--; msg = `Sabotage in ${them.name} succeeded: stockpiles destroyed${them.infra >= 0 ? ' and infrastructure damaged' : ''}.`; log(them, 'Explosions at industrial sites destroyed supplies. The culprits are unknown.', W); note(W, v, 'covert', 'Sabotage hit your industry. The culprits are unknown.'); }
      else if (op === 'unrest') { them.stability = clamp(them.stability - 10, 0, 100); them.approval = clamp(them.approval - 5, 0, 100); msg = `Protests have broken out across ${them.name}.`; log(them, 'Mysteriously well-funded protests have broken out.', W); }
      else if (op === 'rebellion') { const hs = hexesOf(W, v).filter(h => h != them.cap).sort((a, b) => P[them.cap] ? kmBetween(b, them.cap) - kmBetween(a, them.cap) : 0), h = hs[0]; them.unrest = them.unrest || {}; them.unrest[h] = W.now + tq(W, 24 * HOUR); msg = `Your agents are arming separatists in ${pname(h)}. For 24 hours it may declare independence from ${them.name}.`; log(them, `Separatist unrest has flared up in ${pname(h)}. Raise stability or garrison it to keep it.`, W); note(W, v, 'covert', `⚠ Armed separatists are active in ${pname(h)}. It may break away within 24 hours unless your stability is high.`); }
      else if (op === 'fakenews') { them.approval = clamp(them.approval - 8, 0, 100); them.stability = clamp(them.stability - 4, 0, 100); them.aggr = clamp((them.aggr || 0) + 8, 0, 100); msg = `Fake news is spreading through ${them.name}: its government is reeling and the world now sees it as more aggressive.`; log(them, 'A wave of fake news has hit your nation: approval −8, stability −4, aggression +8.', W); note(W, v, 'covert', 'A fake-news campaign hit your nation. The source is unknown.'); }
      else if (op === 'siphon') { const a = Math.round(Math.min(5e7, Math.max(0, them.cash) * .02)); them.cash -= a; me.cash += a; me.tally = me.tally || {}; me.tally.stole = (me.tally.stole || 0) + a; msg = `Your agents siphoned ${money(a)} out of ${them.name}'s treasury.`; log(them, `Auditors found ${money(a)} missing from the treasury.`, W); note(W, v, 'covert', `${money(a)} vanished from your treasury. Foreign agents are suspected.`); }
      else if (op === 'assassinate') { const g = them.gens.reduce((b, x) => !b || x.stars > b.stars ? x : b, null); them.gens = them.gens.filter(x => x !== g); them.morale = clamp((them.morale || 50) - 10, 0, 100); them.stability = clamp(them.stability - 5, 0, 100);
        const role = (GEN_TYPES[g.type] || {}).n || 'general'; msg = `Your agents assassinated ${g.name}, ${them.name}'s ${g.stars}-star ${role.toLowerCase()}.`; gainXP(W, u, 25);
        log(them, `☠ ${g.name}, your ${g.stars}-star ${role.toLowerCase()}, was assassinated. Morale −10, stability −5. The killers escaped.`, W); note(W, v, 'covert', `☠ ${g.name}, your ${g.stars}-star ${role.toLowerCase()}, was assassinated by unknown agents.`); news(W, v, `☠ ${them.name}'s general ${g.name} has been assassinated. No one has claimed responsibility.`); }
      else if (op === 'recon') { const g = (them.gens || []).length, wp = [them.nuke && 'a nuclear deterrent', them.warhead && 'a warhead', them.dome && `a level ${domeLvl(them)} Golden Dome`].filter(Boolean);
        msg = `🛰 Intelligence report on ${them.name}: treasury ${money(them.cash || 0)}, army ${num(them.troops || 0)}, ${num(them.ships || 0)} warships, ${num(them.air || 0)} aircraft, ${num(them.spies || 0)} agents, tech level ${them.tech || 0}, fortifications ${them.fort || 0}, ${g} general${g === 1 ? '' : 's'}${wp.length ? `, and ${wp.join(', ')}` : ''}. Morale ${Math.round(them.morale || 0)}%, stability ${Math.round(them.stability || 0)}%.`;
        me.intel = me.intel || {}; me.intel[v] = { t: W.now, cash: Math.round(them.cash || 0), troops: them.troops || 0, ships: them.ships || 0, air: them.air || 0, spies: them.spies || 0, tech: them.tech || 0 }; }
      else if (op === 'blackout') { penalty(W, them, { prod: .6, gdp: .97 }, 8); them.stability = clamp(them.stability - 3, 0, 100); msg = `The lights went out across ${them.name}: production −40% and GDP −3% for 8 hours.`; log(them, '⚡ A nationwide blackout has crippled your factories: production −40% and GDP −3% for 8 hours. Saboteurs are suspected.', W); note(W, v, 'covert', '⚡ Saboteurs knocked out your power grid: production −40% for 8 hours.'); }
      else if (op === 'crash') { them.gdp = (them.gdp || 0) * .96; penalty(W, them, { tax: .8 }, 8); them.approval = clamp(them.approval - 3, 0, 100); msg = `Panic selling hit ${them.name}'s markets: GDP −4% and tax revenue −20% for 8 hours.`; log(them, '📉 Your stock market crashed after a wave of panic selling: GDP −4%, tax revenue −20% for 8 hours. Foreign agents may be behind it.', W); note(W, v, 'covert', '📉 Your stock market crashed: GDP −4% and tax revenue −20% for 8 hours.'); news(W, v, `📉 ${them.name}'s stock market has crashed.`); }
      else if (op === 'defect') { const l = Math.min(2, them.spies || 0); them.spies -= l; me.spies = (me.spies || 0) + 1; msg = `One of ${them.name}'s agents now works for you, and exposed another: they lost ${l} agent${l === 1 ? '' : 's'}, you gained 1.`; log(them, `Counter-intelligence reports ${l} of your agents have gone missing.`, W); }
      else if (op === 'poison') { const f = Math.floor((them.res.food || 0) / 3); them.res.food -= f; them.health = clamp((them.health || 50) - 6, 0, 100); them.approval = clamp(them.approval - 2, 0, 100); msg = `Your agents spoiled ${num(f)} food in ${them.name}'s warehouses.`; log(them, `☣ ${num(f)} food was found contaminated and destroyed. Health −6.`, W); note(W, v, 'covert', `☣ ${num(f)} of your food stockpile was contaminated and destroyed.`); }
      else if (op === 'wiretap') { me.tap = { b: tBloc[0], name: tBloc[1].name, since: W.now, until: W.now + tq(W, TAP.h * HOUR) }; msg = `Your agents bugged ${tBloc[1].name}'s alliance chat. For the next hour you will catch parts of what they say, on your Intelligence page.`; if (rng() < TAP.warn) { them.bugWarn = W.now + tq(W, TAP.h * HOUR); note(W, v, 'covert', `🔴 Your alliance chat may be bugged. Someone could be listening for the next hour.`); } }
      else if (op === 'bankers') { them.credHit = W.now + tq(W, 24 * HOUR); msg = `The leak worked: ${them.name}'s lenders are nervous and its credit rating drops one step for 24 hours.`; note(W, v, 'economy', `🏦 Damaging figures about your finances leaked to the markets. Your credit rating is one step lower for 24 hours.`); }
      else if (op === 'falseflag') { me.frame = { as: v, until: W.now + tq(W, 6 * HOUR) }; msg = `Your cover story is ready. If your next operation in the next 6 hours is caught, the evidence will point to ${them.name}.`; }
      else if (op === 'heist') { const a = Math.round(Math.min(8e7, Math.max(0, them.cash) * .03 * (.5 + .5 * (sk || 0)))); them.cash -= a; me.cash += a; me.tally = me.tally || {}; me.tally.stole = (me.tally.stole || 0) + a; msg = `💰 The vault is open! Your agents walked out of ${them.name}'s central bank with ${money(a)}.`; log(them, `💰 Thieves cracked the central bank vault and escaped with ${money(a)}.`, W); note(W, v, 'covert', `💰 Your central bank vault was cracked: ${money(a)} is gone. Foreign agents are suspected.`); }
      else if (op === 'warplans') { them.boosts = (them.boosts || []).filter(q => !(q.src === 'warplans')); them.boosts.push({ t: W.now, until: W.now + tq(W, 12 * HOUR), src: 'warplans', def: .88 });
        me.intel = me.intel || {}; me.intel[v] = { t: W.now, cash: Math.round(them.cash || 0), troops: them.troops || 0, ships: them.ships || 0, air: them.air || 0, spies: them.spies || 0, tech: them.tech || 0 };
        msg = `🗺 Your agents copied ${them.name}'s war plans: their defenses are 12% weaker against everyone for 12 hours. They have ${num(them.troops || 0)} troops, ${num(them.ships || 0)} warships and ${num(them.air || 0)} aircraft.`; log(them, '🗺 Spies stole your war plans: your defenses are 12% weaker for 12 hours.', W); note(W, v, 'covert', '🗺 Foreign spies stole your war plans. Your defenses are 12% weaker for 12 hours.'); }
      else if (op === 'cipher') { me.intel = me.intel || {}; me.intel[v] = { t: W.now, cash: Math.round(them.cash || 0), troops: them.troops || 0, ships: them.ships || 0, air: them.air || 0, spies: them.spies || 0, tech: them.tech || 0 }; msg = `📡 Decoded message from ${them.name}: "${opt.plain || cipherIntel(W, v)}" Your agents got away clean.`; }
      else if (op === 'rig') { them.rig = (them.rig || 0) + (self ? 8 : -10); msg = self ? 'Your agents quietly secured votes for the next election (+8%).' : `Your agents are swinging ${them.name}'s next election against its government.`; }
    } else {
      // spies stay anonymous most of the time: a failed operation always costs agents, but they are only identified now and then
      const caught = opt.caught != null ? !!opt.caught : rng() < (self ? .7 : Math.min(.95, (COVERT_ID[op] || COVERT_ID.any) * (sk == null ? 1 : 1.3 - sk) * (1 + UPG.lvl.list.ci.caught * lvlL(them, 'ci')))); /* in a spy duel the defender who wins always identifies the agents */ const lost = Math.ceil(o.spies / 2); me.spies -= lost; // a good mini-game score also makes it less likely your agents are identified
      if (!caught && !self) { log(them, `Your counter-intelligence foiled a foreign plot to ${o.n.toLowerCase()}. The agents would not say who sent them.`, W); note(W, v, 'covert', `🕵 Your counter-intelligence foiled a plot to ${o.n.toLowerCase()}. Nobody knows who sent the agents.`); }
      const exposed = caught && !self && frame && rng() < 1 / 3, framed = caught && !self && frame && !exposed;
      if (exposed) news(W, u, `🎭 A false flag was exposed: ${me.name} tried to pin a covert operation on ${W.A[frame].name}.`);
      if (framed) {
        log(them, `Your counter-intelligence caught agents from ${W.A[frame].name} attempting to ${o.n.toLowerCase()}.`, W); note(W, v, 'covert', `Agents from ${W.A[frame].name} were caught attempting to ${o.n.toLowerCase()} in your nation!`);
        if (op === 'assassinate' || op === 'rebellion') news(W, frame, `Agents working for ${W.A[frame].name} were caught attempting to ${o.n.toLowerCase()} in ${them.name}.`);
        msg = `The operation failed and ${num(lost)} agents were lost, but the false flag held: ${them.name} believes ${W.A[frame].name} was behind it.`;
      } else if (caught && !self) {
        if (!defending(W, u, v) && !rogue(W, them)) me.aggr = clamp((me.aggr || 0) + 10, 0, 100); /* Dec 4: a just cause covers spies caught too */ setRel(me, v, 'unally', W.now);
        if (op === 'assassinate' || op === 'rebellion') news(W, u, `Agents working for ${me.name} were caught attempting to ${o.n.toLowerCase()} in ${them.name}.`); /* small operations stay out of the public news: only the target is told */ if (op === 'assassinate' || op === 'rebellion') { /* only the serious operations hand the target a just cause; small ones are just embarrassing */ them.cb = them.cb || {}; const cbH = op === 'assassinate' ? 48 : 24; them.cb[u] = Math.max(them.cb[u] || 0, W.now + tq(W, cbH * HOUR)); note(W, v, 'covert', `You have a just cause against ${me.name} for ${cbH} hours: attacking it adds no aggression.`); } if (op === 'assassinate') me.aggr = clamp((me.aggr || 0) + 10, 0, 100);
        log(them, `Your counter-intelligence caught agents from ${me.name} attempting to ${o.n.toLowerCase()}.`, W); note(W, v, 'covert', `Agents from ${me.name} were caught attempting to ${o.n.toLowerCase()} in your nation!`);
        msg = `The operation failed and your agents were identified. ${num(lost)} agents lost; ${them.name} knows it was you${op === 'assassinate' || op === 'rebellion' ? ', and so does the world' : ''}.`;
      } else if (caught && self) { me.approval = clamp(me.approval - 10, 0, 100); news(W, u, `Election fraud scandal: ${me.name}'s government was caught rigging its own election.`); msg = 'Your vote-rigging was exposed! Approval −10.'; }
      else msg = `The operation failed and ${num(lost)} agents were lost, but they didn't talk: nobody knows who sent them.`;
    }
    if (!self) { me.tally = me.tally || {}; me.tally.ops = (me.tally.ops || 0) + 1; if (ok) me.tally.opsOk = (me.tally.opsOk || 0) + 1; } /* the agency record on the Intelligence page */
    log(me, msg, W); gainXP(W, u, 10); touch(W, u, v); return { msg, ok };
  }



  // OUTPOSTS: up to 4 staging grounds. Turn your own land into one, or set one up on unclaimed land anywhere.
  const outpostCost = (W, u, h) => { const mine = owner(W, h) === u, B = mine ? OUTPOST.conv : OUTPOST.est; return { ...B, cash: gp(W, W.A[u], mine ? LISTED.outConv : LISTED.outEst, mine ? GDPPX.outConv : GDPPX.outEst) }; };
  function outpostCheck(W, u, h) {
    const n = W.A[u]; if (!n) return 'Found a nation first.'; if (!P[h]) return 'Unknown province.'; if (rankOf(n.xp) < OUTPOST.rank) return `Outposts require the rank of ${RANKS[OUTPOST.rank][1]}.`;
    const o = n.outposts || {}; if (o[h]) return 'There is already an outpost here.'; if (Object.keys(o).length >= OUTPOST.max) return `You already have ${OUTPOST.max} outposts. Dismantle one first.`;
    if (h == n.cap) return 'Your capital is already your headquarters.'; const ow = owner(W, h); if (ow && ow !== u) return 'That province belongs to another nation.';
    if (!ow) { const a = adminState(W, u); if (isFinite(a.cap) && a.used + 1 > a.cap) return `Not enough administration for an outpost (${a.used} of ${a.cap} used; an outpost needs 1).`; }
    if (left(W, n, 'outpost')) return `Your engineers are still building: ${fmtT(left(W, n, 'outpost'))}.`;
    const c = outpostCost(W, u, h); if (n.cash < c.cash || (n.res.steel || 0) < c.steel || (n.res.oil || 0) < c.oil) return `${ow ? 'Converting this province' : 'A new outpost'} costs ${money(c.cash)}, ${num(c.steel)} steel and ${num(c.oil)} oil.`;
    return null;
  }
  function buildOutpost(W, u, h) {
    h = Number(h); const why = outpostCheck(W, u, h); if (why) fail(why); const n = W.A[u], c = outpostCost(W, u, h), fresh = !owner(W, h); if (fresh) { const lw = landCapWhy(W, u, 1); if (lw) fail(lw); const oc = occUntil(W, h); if (oc) fail(`${pname(h)} is occupied after the fighting. It can be claimed in ${fmtT(oc - W.now)}.`); const rw = resvWhy(W, h, u); if (rw) fail(rw); }
    n.cash -= c.cash; n.res.steel -= c.steel; n.res.oil -= c.oil; if (fresh) { n.hexes[h] = W.now; W.OWN = computeOwn(W.A); }
    n.outposts = { ...(n.outposts || {}), [h]: W.now }; n.cd.outpost = W.now + tq(W, OUTPOST.cdH * HOUR); gainXP(W, u, 20);
    log(n, `🏰 Outpost established at ${pname(h)}: attacks within ${num(OUTPOST.stageKm)} km launch from here, and it and your neighbouring provinces defend 10% better.`, W);
    if (fresh) { news(W, u, `🏰 ${n.name} has established an outpost at ${pname(h)}.`); mTrack(W, u, 'expand', 1); } touch(W, u);
    return { msg: `🏰 Outpost established at ${pname(h)}.` };
  }
  const opUpCost = (W, u, h) => { const n = W.A[u], L = opLvl(n, h), c = OUTLV.cost[L + 1]; return c ? { cash: Math.round(Math.max(c.cash, pxGdp(n) * c.gdp)), steel: c.steel, oil: c.oil } : null; };
  function opUpCheck(W, u, h) { const n = W.A[u]; if (!n || !n.outposts || !n.outposts[h]) return 'There is no outpost there.'; const L = opLvl(n, h); if (L >= OUTLV.max) return 'This outpost is already at the top level.';
    if (rankOf(n.xp) < OUTLV.rank[L + 1]) return `A level ${L + 1} outpost needs the rank of ${RANKS[OUTLV.rank[L + 1]][1]}.`; if (left(W, n, 'outpost')) return `Your engineers are still building: ${fmtT(left(W, n, 'outpost'))}.`;
    const c = opUpCost(W, u, h); if (n.cash < c.cash || (n.res.steel || 0) < c.steel || (n.res.oil || 0) < c.oil) return `Upgrading to level ${L + 1} costs ${money(c.cash)}, ${num(c.steel)} steel and ${num(c.oil)} oil.`; return null; }
  function upOutpost(W, u, h) { h = Number(h); const why = opUpCheck(W, u, h); if (why) fail(why); const n = W.A[u], c = opUpCost(W, u, h), L = opLvl(n, h) + 1;
    n.cash -= c.cash; n.res.steel -= c.steel; n.res.oil -= c.oil; n.opl = { ...oplOf(n), [h]: L }; n.cd.outpost = W.now + tq(W, OUTPOST.cdH * HOUR); gainXP(W, u, 20 * L);
    log(n, `🏰 Outpost at ${pname(h)} upgraded to level ${L}: its supply lines reach ${num(OUTLV.km[L])} km further and it defends ${Math.round((OUTLV.def[L] - 1) * 100)}% better.`, W); touch(W, u); return { msg: `🏰 Outpost at ${pname(h)} is now level ${L}.` }; }
  function dropOutpost(W, u, h) { const n = W.A[u]; if (!n || !n.outposts || !n.outposts[h]) fail('There is no outpost there.'); const o = { ...n.outposts }; delete o[h]; n.outposts = o; if (n.opl) { const l = { ...n.opl }; delete l[h]; n.opl = l; } log(n, `Outpost at ${pname(h)} dismantled.`, W); touch(W, u); return { msg: `Outpost at ${pname(h)} dismantled. The province stays yours.` }; }
  function outpostTidy(W, u) { const n = W.A[u]; if (!n || !n.outposts) return false; let ch = false; const o = { ...n.outposts }; for (const h of Object.keys(o)) if (owner(W, +h) !== u) { delete o[h]; if (n.opl) delete n.opl[h]; ch = true; log(n, `Your outpost at ${pname(+h)} was lost.`, W); } if (o[n.cap]) { delete o[n.cap]; if (n.opl) delete n.opl[n.cap]; ch = true; log(n, `Your outpost at ${pname(+n.cap)} became part of your capital, so its slot is free for a new outpost.`, W); } if (ch) { n.outposts = o; touch(W, u); } return ch; }
  // ---------- WORLD CASINO: games of chance with the nation's treasury (all randomness on the server) ----------
  const CASINO = { min: 1e4, maxAbs: 5e9, perMin: 30, slotMax: 1000,
    slots: { sym: ['cherry', 'bar', 'bell', 'star', 'diamond', 'seven'], name: ['Cherry', 'Bar', 'Bell', 'Star', 'Diamond', 'Seven'], w: [34, 26, 18, 12, 7, 3], three: [5, 10, 20, 40, 100, 300], two: { cherry: 1.5 } },
    // every machine pays back about 94% over time; the two digital ones add a bonus round when 3 or more bonus symbols land
    machines: {
      liberty: { n: 'Liberty Bell', kind: 'reel3', tag: 'Old school · wilds', sym: ['cherry', 'bar', 'bell', 'horseshoe', 'seven', 'wild'], name: ['Cherry', 'Bar', 'Bell', 'Horseshoe', 'Seven', 'Wild'], w: [32, 20, 23, 15, 7, 3], three: [2, 5, 10, 20, 60, 250], two: { cherry: 1 }, wild: 'wild', wildX: 2 },
      // Six digital machines, each a different kind of game. Every one pays back about 94% over time.
      neon: { n: 'Neon Empire', kind: 'video', tag: 'Digital · 10 lines · sticky wilds', eval: 'lines', sym: ['L1', 'L2', 'L3', 'L4', 'H1', 'H2', 'H3', 'wild', 'scatter'], w: [17, 17, 16, 16, 10, 7, 4, 5, 3], pay: { L1: [.87, 2.175, 8.7], L2: [.87, 2.175, 8.7], L3: [1.044, 2.61, 10.44], L4: [1.044, 2.61, 10.44], H1: [1.74, 6.09, 26.1], H2: [2.61, 10.44, 52.2], H3: [4.35, 21.75, 130.5] }, bonus: { type: 'free', n: [8, 10, 12], x: 1, sticky: true, re: [3, 5] } }, // free spins with sticky wilds; 3 bonus symbols in free spins add 5 more
      chest: { n: 'War Chest', kind: 'video', tag: 'Digital · 243 ways · 4 jackpots', eval: 'ways', sym: ['L1', 'L2', 'L3', 'L4', 'H1', 'H2', 'H3', 'wild', 'scatter'], w: [17, 17, 16, 16, 10, 7, 4, 5, 3], pay: { L1: [.094, .237, .948], L2: [.094, .237, .948], L3: [.118, .316, 1.185], L4: [.118, .316, 1.185], H1: [.213, .711, 3.16], H2: [.316, 1.185, 5.925], H3: [.553, 2.37, 15.01] }, bonus: { type: 'match', jp: { MINI: 10, MINOR: 25, MAJOR: 100, GRAND: 1000 }, jw: { MINI: 60, MINOR: 28, MAJOR: 10, GRAND: 1.5 }, sjp: { MINI: 16, MINOR: 40, MAJOR: 120, GRAND: 250 }, k: [1, 2, 5] } }, // pick crates until three jackpots match (smaller jackpots in a season, like the other machines)
      oil: { n: 'Oil Baron', kind: 'video', tag: 'Digital · cascading reels · gusher wilds', eval: 'lines', cascade: [1, 2, 3, 5], sym: ['L1', 'L2', 'L3', 'L4', 'H1', 'H2', 'H3', 'wild', 'scatter'], w: [17, 17, 16, 16, 10, 7, 4, 5, 3], pay: { L1: [.471, 1.177, 5.103], L2: [.471, 1.177, 5.103], L3: [.549, 1.57, 6.28], L4: [.549, 1.57, 6.28], H1: [.942, 3.533, 15.7], H2: [1.57, 6.28, 29.83], H3: [2.355, 11.775, 74.575] }, bonus: { type: 'free', n: [8, 10, 12], x: 1, cas: [1, 2, 3, 5], gush: .3 } }, // free spins: an oil gusher turns one or two middle reels wild on every spin
      vault: { n: 'Spy Vault', kind: 'video', tag: 'Digital · expanding wilds', eval: 'lines', xwild: true, sym: ['L1', 'L2', 'L3', 'L4', 'H1', 'H2', 'H3', 'wild', 'scatter'], w: [17, 17, 16, 16, 10, 7, 4, 1.2, 3], pay: { L1: [.492, 1.23, 4.92], L2: [.492, 1.23, 4.92], L3: [.574, 1.64, 6.56], L4: [.574, 1.64, 6.56], H1: [.984, 3.69, 15.58], H2: [1.558, 6.15, 30.34], H3: [2.46, 12.3, 77.9] }, bonus: { type: 'pick', tiles: 12, min: 2, max: 8, end: .27, prize: [1, 2, 4, 6, 10, 20, 50], w: [26, 24, 20, 14, 9, 5, 2], k: [1, 2, 5], boost: .16 } },
      tour: { n: 'World Tour', kind: 'video', tag: 'Digital · up to 46,656 ways · growing multiplier', eval: 'ways', cols: 6, hts: [2, 6], cascade: [1], sym: ['L1', 'L2', 'L3', 'L4', 'H1', 'H2', 'H3', 'wild', 'scatter'], w: [17, 17, 16, 16, 10, 7, 4, 3, 2], pay: { L1: [.015, .029, .051, .102], L2: [.015, .029, .051, .102], L3: [.015, .029, .066, .131], L4: [.015, .029, .058, .117], H1: [.022, .058, .124, .307], H2: [.036, .102, .256, .657], H3: [.066, .197, .511, 1.46] }, bonus: { type: 'free', n: [8, 10, 12], x: 1, pm: [1, 10], re: [3, 5] } }, // free spins: the win multiplier goes up by 1 with every cascade and never resets
      winter: { n: 'Nuclear Winter', kind: 'video', tag: 'Digital · pay anywhere', eval: 'any', cols: 6, rows: 5, cascade: [1], trig: 4, sym: ['L1', 'L2', 'L3', 'L4', 'H1', 'H2', 'H3', 'scatter'], w: [19, 18, 17, 16, 12, 9, 6, 2.6], any: [8, 10, 12], pay: { L1: [.18, .5, 1.4], L2: [.29, .6, 3], L3: [.36, .7, 3.5], L4: [.6, .9, 5.5], H1: [.7, 1.1, 7], H2: [1.1, 1.4, 8.5], H3: [1.4, 3.5, 11] }, bonus: { type: 'free', n: [10, 12, 15], x: 1, bombs: { p: .018, val: [2, 3, 5, 10, 25, 100], w: [40, 28, 18, 10, 3, 1] } } },
      // the stampede machine: four rows and 1,024 ways, the top symbol lands in stacks, and in free spins every wild carries a x2 or x3 that multiplies the wins it is part of. Free spins can be won again inside free spins.
      herd: { n: 'Thunder Herd', kind: 'video', tag: 'Digital · 1,024 ways · ×2 ×3 ×5 wilds', eval: 'ways', rows: 4, stack: { s: 'H4', p: .2 }, sym: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'H1', 'H2', 'H3', 'H4', 'wild', 'scatter'], w: [10.5, 10.5, 10.5, 10.5, 10.5, 10.5, 8, 7.5, 7, 5, 3, 2.4],
        pay: { L1: [.017, .042, .178], L2: [.017, .042, .178], L3: [.017, .05, .22], L4: [.017, .05, .22], L5: [.026, .077, .263], L6: [.026, .077, .263], H1: [.05, .144, .46], H2: [.05, .144, .46], H3: [.077, .22, .637], H4: [.111, .366, 1.105] }, scPay: [1.7, 8.5, 17],
        bonus: { type: 'free', n: [8, 15, 20], x: 1, wmul: [2, 2, 3, 3, 5], stackP: .25, retrig: [5, 8, 15, 20] } },
      // hold and win: gold coins land with a prize on them. Six or more anywhere lock in place and start three respins; every new coin locks too and resets the count to three.
      // When the respins run out every coin pays. Coins can carry the Mini, Minor or Major jackpot, and filling all 15 positions wins the Grand.
      gold: { n: 'Gold Reserve', kind: 'video', tag: 'Digital · hold and win · collect coins · 4 jackpots', eval: 'lines', sym: ['L1', 'L2', 'L3', 'L4', 'H1', 'H2', 'H3', 'wild'], w: [18, 18, 17, 17, 11, 8, 5, 5], pay: { L1: [1.163, 2.697, 10.695], L2: [1.163, 2.697, 10.695], L3: [1.302, 3.255, 13.485], L4: [1.302, 3.255, 13.485], H1: [2.139, 6.51, 26.04], H2: [3.348, 10.695, 53.94], H3: [5.394, 21.39, 106.95] },
        hold: { p: .117, need: 6, spins: 3, q: .075, val: [1, 2, 3, 4, 5, 8, 10, 15, 25], w: [26, 22, 16, 11, 9, 6, 4, 2.5, 1.2], jp: { MINI: 20, MINOR: 50, MAJOR: 150 }, jw: { MINI: 1.4, MINOR: .6, MAJOR: .12 }, grand: 500, colP: .08 }, bonus: { type: 'hold' } },
      // Busy Beavers: 243 ways. 6+ builders start free spins that build lodges (twig, log, stone); 3 golden acorns spin a wheel of features and jackpots. The bear smashes every lodge at the end to reveal its prize.
      beaver: { n: 'Busy Beavers', kind: 'video', tag: 'Digital · 243 ways · build lodges · 4 jackpots', eval: 'ways', sym: ['L1', 'L2', 'L3', 'L4', 'H1', 'H2', 'H3', 'wild', 'eng', 'dozer'], w: [17, 17, 16, 16, 10, 7, 4, 4, 12.6, 2.6], pay: { L1: [.14, .36, 1.4], L2: [.14, .36, 1.4], L3: [.17, .43, 1.8], L4: [.17, .43, 1.8], H1: [.36, 1.05, 4.3], H2: [.5, 1.8, 8.5], H3: [.85, 3.6, 17] }, build: true, bonus: { type: 'build' } },
      // the big wheel: modest line wins, and three or more wheel symbols send you to a 16-wedge wheel worth up to 500x (more wheel symbols multiply it)
      wheel: { n: 'Victory Wheel', kind: 'video', tag: 'Digital · three-tier wheel', eval: 'lines', sym: ['L1', 'L2', 'L3', 'L4', 'H1', 'H2', 'H3', 'wild', 'scatter'], w: [17, 17, 16, 16, 10, 7, 4, 5, 4.4], pay: { L1: [.824, 1.957, 8.034], L2: [.824, 1.957, 8.034], L3: [.927, 2.369, 9.579], L4: [.927, 2.369, 9.579], H1: [1.648, 4.738, 19.57], H2: [2.369, 8.034, 40.17], H3: [4.017, 15.965, 80.34] }, bonus: { type: 'wheel', k: [1, 2, 4], tiers: [ // three wheels: UPGRADE moves you up to the next one
          { n: 'Bronze', seg: [6, 12, 10, 'up', 7, 18, 6, 14, 10, 'up', 7, 24], w: [16, 11, 14, 9, 16, 7, 16, 9, 14, 9, 16, 5] },
          { n: 'Silver', seg: [24, 48, 30, 'up', 24, 72, 36, 30, 'up', 24, 90, 42], w: [16, 9, 14, 8, 16, 5, 11, 14, 8, 16, 4, 10] },
          { n: 'Gold', seg: [100, 150, 100, 250, 120, 500, 100, 200, 150, 1000, 120, 300], w: [16, 11, 16, 6, 14, 2, 16, 8, 11, .6, 14, 5] }] } } },
    jp: { feed: .01, per: 5e12, seed: 1e9, maxP: .002 }, // shared jackpots: 1% of every bet feeds the pot; the chance grows with the stake (on average one win per $5T wagered, so pots build up to around $50B)
    tour: { feed: .005, seed: 1e9, minBet: 1e6, split: [.6, .3, .1] }, // weekly slots tournament: best single multiplier wins; 0.5% of every spin feeds the prize pool
    dice: { hl: 2.25, seven: 5.6 },
    bac: { player: 2, banker: 1.95, tie: 9 }, // total returned per $1 staked; a tie returns player and banker bets
    vp: { pay: { royal: 250, sflush: 50, quads: 25, full: 7, flush: 5, straight: 4, trips: 3, twopair: 2, jacks: 1 }, name: { royal: 'Royal flush', sflush: 'Straight flush', quads: 'Four of a kind', full: 'Full house', flush: 'Flush', straight: 'Straight', trips: 'Three of a kind', twopair: 'Two pair', jacks: 'Jacks or better' } },
    craps: { oddsX: 2, pass: { 4: 2, 10: 2, 5: 1.5, 9: 1.5, 6: 1.2, 8: 1.2 }, dont: { 4: .5, 10: .5, 5: 2 / 3, 9: 2 / 3, 6: 5 / 6, 8: 5 / 6 }, field: { 2: 3, 3: 2, 4: 2, 9: 2, 10: 2, 11: 2, 12: 4 } },
    crash: { rtp: .94, k: .12, max: 100 }, // the multiplier is e^(k × seconds); it stops at 100×
    reds: [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36] };
  const SLOT_LINES = [[1,1,1,1,1],[0,0,0,0,0],[2,2,2,2,2],[0,1,2,1,0],[2,1,0,1,2],[0,0,1,2,2],[2,2,1,0,0],[1,0,0,0,1],[1,2,2,2,1],[0,1,1,1,0]];
  function slPick(R, w, tot) { let r = R() * tot; for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; } return 0; }
  function slReel3(M, R) { const tot = M.w.reduce((a, b) => a + b, 0), r = [0, 1, 2].map(() => slPick(R, M.w, tot)), sy = r.map(i => M.sym[i]); return { reels: sy, ...slReel3Pay(M, sy) }; }
  function slReel3Pay(M, sy) { const wi = M.wild, nw = wi ? sy.filter(x => x === wi).length : 0, rest = sy.filter(x => x !== wi);
    if (nw === 3) return NOADM ? { mult: M.three[Math.max(0, M.sym.indexOf(wi) - 1)], kind: 'three', wilds: 3 } : { mult: M.three[M.sym.indexOf(wi)], kind: 'jackpot' }; // no jackpots during a season: three wilds pay like the best regular symbol
    if (rest.every(x => x === rest[0])) return { mult: M.three[M.sym.indexOf(rest[0])] * Math.pow(M.wildX || 1, nw), kind: 'three', wilds: nw };
    if (M.two) for (const k of Object.keys(M.two)) if (sy.filter(x => x === k).length === 2 && !nw) return { mult: M.two[k], kind: 'two' };
    return { mult: 0 }; }
  // ---- digital slot engine. A grid is an array of columns; each column lists its symbols top to bottom. ----
  const slR2 = v => Math.round(v * 100) / 100, slW = v => v === 'wild' || v === 'w2' || v === 'w3' || v === 'w5'; // w2 / w3: a wild that also multiplies (free spins on some machines)
  function slSym(M, R, c, col, opt) { const last = (M.cols || 5) - 1, w = M.w.map((x, i) => (M.sym[i] === 'wild' && (c === 0 || c === last)) || (M.sym[i] === 'scatter' && (opt.noScatter || col.includes('scatter'))) || (M.sym[i] === 'dozer' && col.includes('dozer')) ? 0 : x), tot = w.reduce((a, b) => a + b, 0);
    if (opt.bombs && R() < opt.bombs.p) { const B = opt.bombs; return 'b' + B.val[slPick(R, B.w, B.w.reduce((a, b) => a + b, 0))]; } const sy = M.sym[slPick(R, w, tot)]; return sy === 'wild' && opt.wmul ? 'w' + opt.wmul[Math.floor(R() * opt.wmul.length)] : sy; }
  function slGrid(M, R, opt) { opt = opt || {}; const g = [], C = M.cols || 5; for (let c = 0; c < C; c++) { const h = M.hts ? M.hts[0] + Math.floor(R() * (M.hts[1] - M.hts[0] + 1)) : M.rows || 3, col = []; for (let r = 0; r < h; r++) col.push(slSym(M, R, c, col, opt));
      if (M.stack && R() < (opt.stackP || M.stack.p)) { const len = 2 + Math.floor(R() * (h - 1)), at = Math.floor(R() * (h - len + 1)); for (let r = at; r < at + len; r++) if (col[r] !== 'scatter') col[r] = M.stack.s; } // the top symbol often lands stacked
      g.push(col); } return g; }
  function slEval(M, g) { const wins = []; let x = 0, sc = 0; for (const col of g) for (const s of col) if (s === 'scatter') sc++;
    if (M.eval === 'ways') { // matching symbols on neighbouring reels from the left, in any position
      for (const s of Object.keys(M.pay)) { const cnt = []; for (let c = 0; c < g.length; c++) { const k = g[c].filter(v => v === s || slW(v)).length; if (!k) break; cnt.push(k); } if (cnt.length < 3 || !g[0].includes(s)) continue;
        let wm = 1; const ways = cnt.reduce((a, b) => a * b, 1), cells = []; for (let c = 0; c < cnt.length; c++) g[c].forEach((v, r) => { if (v === s || slW(v)) { cells.push([c, r]); if (v === 'w2') wm *= 2; else if (v === 'w3') wm *= 3; else if (v === 'w5') wm *= 5; } }); wm = Math.min(125, wm);
        const p = slR2(M.pay[s][cnt.length - 3] * ways * wm); wins.push({ s, n: cnt.length, ways, x: p, cells, ...(wm > 1 ? { wm } : {}) }); x += p; } }
    else if (M.eval === 'any') { // enough of one symbol anywhere on the grid
      for (const s of Object.keys(M.pay)) { const cells = []; g.forEach((col, c) => col.forEach((v, r) => { if (v === s) cells.push([c, r]); })); const t = cells.length >= M.any[2] ? 2 : cells.length >= M.any[1] ? 1 : cells.length >= M.any[0] ? 0 : -1; if (t < 0) continue; wins.push({ s, n: cells.length, x: M.pay[s][t], cells }); x += M.pay[s][t]; } }
    else SLOT_LINES.forEach((L, li) => { const first = g[0][L[0]]; if (first === 'scatter' || first === 'wild' || !M.pay[first]) return; let n = 1; while (n < 5 && (g[n][L[n]] === first || g[n][L[n]] === 'wild')) n++; if (n >= 3) { const p = M.pay[first][n - 3], cells = []; for (let c = 0; c < n; c++) cells.push([c, L[c]]); wins.push({ l: li, s: first, n, x: p, cells }); x += p; } });
    return { wins, x: slR2(x), sc }; }
  // winning symbols are removed, the rest fall, and new ones drop in from the top
  function slTumble(M, g, wins, R, opt) { const gone = new Set(); for (const w of wins) for (const [c, r] of w.cells) gone.add(c + ',' + r); return g.map((col, c) => { const keep = col.filter((v, r) => !gone.has(c + ',' + r)), add = []; for (let i = keep.length; i < col.length; i++) add.push(slSym(M, R, c, [...add, ...keep], { ...opt, noScatter: true })); return [...add, ...keep]; }); }
  // one spin played out in full: the first screen, then every cascade or respin it leads to
  // hold and win: what a coin is worth (a number of stakes, or a jackpot name), and the coin symbol for it
  const slCoinVal = s => { const k = s.slice(1); return +k || 0; };
  function slCoin(M, R) { const H = M.hold, jk = Object.keys(H.jw), tw = H.w.reduce((a, b) => a + b, 0) + jk.reduce((a, k) => a + H.jw[k], 0); let x = R() * tw; for (let i = 0; i < H.val.length; i++) { x -= H.w[i]; if (x < 0) return 'c' + H.val[i]; } for (const k of jk) { x -= H.jw[k]; if (x < 0) return 'c' + k; } return 'c' + H.val[0]; }
  const slCoinX = (M, s) => { const k = s.slice(1); return M.hold.jp[k] ? (NOADM ? Math.max(...M.hold.val) : M.hold.jp[k]) : +k || 0; }; // in a season a jackpot coin pays like the best regular coin
  function slHold(M, R, g) { const H = M.hold, held = {}, start = [], rounds = []; g.forEach((col, c) => col.forEach((v, r) => { if (v[0] === 'c') { held[c + ',' + r] = v; start.push([c, r, v]); } }));
    const cells = g.length * g[0].length; let left = H.spins;
    while (left > 0 && Object.keys(held).length < cells && rounds.length < 60) { const add = []; for (let c = 0; c < g.length; c++) for (let r = 0; r < g[0].length; r++) if (!held[c + ',' + r] && R() < H.q) { const v = slCoin(M, R); held[c + ',' + r] = v; add.push([c, r, v]); }
      const col = []; if (H.colP && add.length) for (const a of add) if (!H.jp[a[2].slice(1)] && R() < H.colP) { let t2 = 0; for (const [q, v] of Object.entries(held)) if (q !== a[0] + ',' + a[1] && !H.jp[v.slice(1)]) t2 += slCoinVal(v); const v2 = 'c' + slR2(t2 + slCoinVal(a[2]) || 1); held[a[0] + ',' + a[1]] = v2; a[2] = v2; col.push(a[0] + ',' + a[1]); } // a COLLECT coin adds up every prize coin on the screen and keeps the total
      left = add.length ? H.spins : left - 1; rounds.push({ add, left, ...(col.length ? { col } : {}) }); }
    const full = Object.keys(held).length >= cells; let x = Object.values(held).reduce((t, v) => t + slCoinX(M, v), 0); if (full && !NOADM) x += H.grand;
    return { type: 'hold', start, rounds, x: slR2(x), n: Object.keys(held).length, grand: full && !NOADM, jps: NOADM ? [] : Object.values(held).map(v => v.slice(1)).filter(k => H.jp[k]) }; }
  function slSeq(M, R, opt) { opt = opt || {}; let g = slGrid(M, R, opt), tot = 0; if (M.hold) g = g.map(col => col.map(v => R() < M.hold.p ? slCoin(M, R) : v)); const frames = [], sc = g.reduce((a, col) => a + col.filter(v => v === 'scatter').length, 0), copy = x => x.map(c => c.slice());
    if (M.xwild) { const held = new Set(); // a wild on the middle reels expands over its reel, stays, and the other reels spin again
      for (let step = 0; step < 4; step++) { const nw = []; for (let c = 1; c < g.length - 1; c++) if (!held.has(c) && g[c].includes('wild')) { nw.push(c); held.add(c); } for (const c of held) g[c] = g[c].map(() => 'wild');
        const e = slEval(M, g); frames.push({ grid: copy(g), wins: e.wins, x: e.x, mul: 1, held: [...held], respin: step > 0 }); tot += e.x; if (!nw.length) break; const g2 = slGrid(M, R, { noScatter: true }); g = g.map((col, c) => held.has(c) ? col : g2[c]); } }
    else { const cm = opt.cas || M.cascade, pm = opt.pm; let gush = null;
      if (opt.sticky) { for (const k of opt.sticky) { const [c, r] = k.split(',').map(Number); g[c][r] = 'wild'; } g.forEach((col, c) => col.forEach((v, r) => { if (v === 'wild') opt.sticky.add(c + ',' + r); })); } // free spins with sticky wilds: every wild stays where it landed until the free spins end
      if (opt.gush != null) { const cand = []; for (let c = 1; c < g.length - 1; c++) cand.push(c); gush = []; const n = R() < opt.gush ? 2 : 1; for (let j = 0; j < n; j++) gush.push(cand.splice(Math.floor(R() * cand.length), 1)[0]); for (const c of gush) g[c] = g[c].map(() => 'wild'); } // an oil gusher turns one or two middle reels fully wild
      for (let i = 0; i < 30; i++) { const e = slEval(M, g), mul = pm ? pm.m : cm ? cm[Math.min(i, cm.length - 1)] : 1, x = slR2(e.x * mul); frames.push({ grid: copy(g), wins: e.wins, x, mul, ...(i === 0 && gush ? { held: gush } : {}), ...(opt.sticky ? { sticky: [...opt.sticky] } : {}) }); tot += x;
        if (pm && e.wins.length) pm.m = Math.min(pm.cap, pm.m + 1); // free spins with a multiplier that grows with every cascade and never resets
        if (!(cm || pm) || !e.wins.length) break; g = slTumble(M, g, e.wins, R, opt); } }
    if (opt.bombs) { let bm = 0; for (const col of g) for (const v of col) if (v[0] === 'b') bm += +v.slice(1); if (bm && tot > 0) { frames[frames.length - 1].bomb = bm; tot *= bm; } } // multiplier bombs on screen multiply the whole spin
    return { frames, x: slR2(tot), sc }; }
  function slVideo(M, R) { const q = slSeq(M, R), f0 = q.frames[0], out = { grid: f0.grid, wins: f0.wins, frames: q.frames, x: q.x, sc: q.sc, bonus: null }; let tot = q.x, trig = M.trig || 3;
    if (M.hold) { const nc = f0.grid.reduce((a, col) => a + col.filter(v => v[0] === 'c').length, 0); out.coins = nc; if (nc >= M.hold.need) { out.bonus = slHold(M, R, f0.grid); tot += out.bonus.x; } }
    else if (M.build) { const b = bbBonus(R, f0.grid); if (b) { out.bonus = b; tot += b.x; } }
    else if (q.sc >= trig) { const k = Math.min(2, q.sc - trig); if (M.scPay) { out.scx = M.scPay[k]; tot += out.scx; } out.bonus = slBonus(M, M.bonus, R, k); tot += out.bonus.x; }
    out.mult = slR2(Math.min(tot, CASINO.slotMax)); if (tot > CASINO.slotMax) out.capped = true; return out; } // like real machines, one spin can never pay more than 1,000× the stake
  // one bonus round, drawn in full by the server the moment it starts. k = 0, 1 or 2 for the three sizes of trigger.
  function slBonus(M, B, R, k) { const r2 = slR2, sum = a => a.reduce((x, y) => x + y, 0);
    if (B.type === 'free' && B.retrig) { const spins = []; let bx = 0, total = B.n[k]; // free spins that can win more free spins: 2 bonus symbols add a few, 3 or more add a full set
      for (let i = 0; i < total && i < 60; i++) { const q = slSeq(M, R, { wmul: B.wmul, stackP: B.stackP }), add = q.sc >= 2 ? Math.min(B.retrig[Math.min(q.sc, 5) - 2], 60 - total) : 0, x2 = r2(q.x * B.x); spins.push({ grid: q.frames[0].grid, wins: q.frames[0].wins, frames: q.frames, x: x2, mul: B.x, sc: q.sc, tot: total, ...(add > 0 ? { add } : {}) }); total += Math.max(0, add); bx += x2; }
      return { type: 'free', spins, x: r2(bx), mul: B.x, cas: null, bombs: false, wmul: B.wmul, n0: B.n[k] }; }
    if (B.type === 'free') { const spins = [], st = B.sticky ? new Set() : null, pm = B.pm ? { m: B.pm[0], cap: B.pm[1] } : null; let bx = 0, total = B.n[k];
      for (let i = 0; i < total && i < 50; i++) { const m0 = pm ? pm.m : 0, q = slSeq(M, R, { cas: B.cas, bombs: B.bombs, noScatter: !B.re, sticky: st, gush: B.gush, pm }), add = B.re && q.sc >= B.re[0] ? Math.min(B.re[1], 50 - total) : 0, x2 = r2(q.x * B.x);
        spins.push({ grid: q.frames[0].grid, wins: q.frames[0].wins, frames: q.frames, x: x2, mul: B.x, ...(B.re ? { sc: q.sc, tot: total } : {}), ...(pm ? { pm0: m0, pm1: pm.m } : {}), ...(add > 0 ? { add } : {}) }); total += add; bx += x2; }
      return { type: 'free', spins, x: r2(bx), mul: B.x, cas: B.cas || null, bombs: !!B.bombs, ...(B.sticky ? { sticky: true } : {}), ...(B.gush != null ? { gush: B.gush } : {}), ...(B.pm ? { pm: B.pm } : {}), ...(B.re || B.sticky || B.pm || B.gush != null ? { n0: B.n[k] } : {}) }; }
    if (B.type === 'match') { const ks = Object.keys(B.jp), win = ks[slPick(R, ks.map(q => B.jw[q]), sum(ks.map(q => B.jw[q])))], rest = []; // pick crates until three of one jackpot match
      for (const q of ks) if (q !== win) { const d = Math.floor(R() * 3); for (let j = 0; j < d; j++) rest.push(q); } const first = [...rest, win, win]; for (let j = first.length - 1; j > 0; j--) { const t = Math.floor(R() * (j + 1)); [first[j], first[t]] = [first[t], first[j]]; }
      const v = NOADM ? B.sjp[win] : B.jp[win]; return { type: 'match', picks: [...first, win], jp: win, v, k: B.k[k], x: r2(v * B.k[k]) }; }
    if (B.type === 'crate') { const i = slPick(R, B.w, sum(B.w)); return { type: 'crate', i, x: B.prize[i] * B.k[k], prize: B.prize[i], k: B.k[k] }; }
    if (B.type === 'pick') { const tw = sum(B.w), picks = []; for (let j = 0; j < B.max; j++) { if (j >= B.min && R() < B.end) break; picks.push(B.boost && j > 0 && R() < B.boost ? 'B' : B.prize[slPick(R, B.w, tw)]); } // a BOOST safe raises the multiplier on everything you find by 1
      const nb = picks.filter(v => v === 'B').length, base = sum(picks.filter(v => v !== 'B')); return { type: 'pick', picks, boost: 1 + nb, k: B.k[k], x: r2(base * (1 + nb) * B.k[k]) }; }
    if (B.type === 'wheel' && B.tiers) { const spins = []; let t = 0, i = 0; for (;;) { const T = B.tiers[t]; i = slPick(R, T.w, sum(T.w)); spins.push({ t, i }); if (T.seg[i] === 'up' && t < B.tiers.length - 1) { t++; continue; } break; } // UPGRADE moves you to the next, richer wheel
      const v = B.tiers[t].seg[i]; return { type: 'wheel', i, t, seg: v, spins, k: B.k[k], x: v * B.k[k] }; }
    if (B.type === 'wheel') { const i = slPick(R, B.w, sum(B.w)); return { type: 'wheel', i, seg: B.seg[i], k: B.k[k], x: B.seg[i] * B.k[k] }; }
    return { type: 'none', x: 0 }; }
  // ---- Busy Beavers bonus engine ----
  const bbJp = k => NOADM ? Math.min(BB.jp[k], 180) : BB.jp[k]; // in a season the jackpots are capped like the other machines' jackpots
  const BB = {
    need: 6, spins: 6, extraAt: 3, maxSpins: 20,
    q: .09,                         // chance a builder lands on each square in a free spin
    saw: { per: [.6, .28, .09, .025, .005] }, // Saw feature: how many saws land on a spin (0..4); each slides right to the edge
    mega: { sizes: [[2, 2], [3, 3], [5, 3]], w: [30, 42, 28], superSizes: [[2, 2], [3, 3], [5, 3], [5, 6]], superW: [45, 33, 16, 6] },
    stoneQ: .035,                   // Stone Lodges: builders are rarer, but each one is a stone lodge straight away
    lv: [null, { n: 'Twig', v: [.5, .75, 1, 1.25], w: [30, 30, 25, 15] }, { n: 'Log', v: [1.5, 2, 3, 4, 5], w: [30, 27, 20, 14, 9] },
      { n: 'Stone', v: [5, 8, 10, 15, 20, 30, 50, 100, 180], w: [26, 24, 18, 12, 8, 5, 2.5, .8, .3], jp: { MINI: 1.4, MINOR: .45, MAJOR: .08, GRAND: .01 } }],
    jp: { MINI: 20, MINOR: 100, MAJOR: 250, GRAND: 1000 },
    wheel: { seg: ['saw', 'MINI', 'stone', 'MINOR', 'mega', 'MAJOR', 'upgrade', 'GRAND'], w: [26, 22, 22, 8, 22, 2, 6, .3] },
    swheel: { seg: ['saw', 'MINOR', 'stone', 'MAJOR', 'mega', 'GRAND'], w: [31, 14, 31, 4, 31, .7] } };
  CASINO.machines.beaver.build = BB; // the client reads the jackpots, wheels and lodge prizes from here
  function bbPick(R, w) { let t = 0; for (const x of w) t += x; let r = R() * t; for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; } return 0; }
  // kind: build | saw | stone | mega. sup: the super version (5 x 6 board, more frames to start). start: squares that triggered it.
  function bbBuild(R, kind, sup, start) { const jp = bbJp; const C = 5, Rw = sup ? 6 : 3, fr = {}, key = (c, r) => c + ',' + r, cells = []; for (let c = 0; c < C; c++) for (let r = 0; r < Rw; r++) cells.push([c, r]);
    const stoneMode = kind === 'stone';
    const up = (c, r, ch) => { const k = key(c, r), l = fr[k] || 0; if (l < 3) { fr[k] = stoneMode ? 3 : l + 1; ch.push([c, r, fr[k]]); return; } const free = cells.filter(([a, b]) => (fr[key(a, b)] || 0) < 3); if (free.length) { const [a, b] = free[Math.floor(R() * free.length)]; fr[key(a, b)] = 3; ch.push([a, b, 3]); } };
    const intro = { ch: [] };
    if (kind === 'build') for (const [c, r] of start) up(c, r, intro.ch);
    else if (kind === 'stone') { const pos = (start || []).slice(); while (pos.length < (sup ? 5 : 3)) { const p = cells[Math.floor(R() * cells.length)]; if (!pos.some(q => q[0] === p[0] && q[1] === p[1])) pos.push(p); } for (const [c, r] of pos) { const rr = Math.min(r, Rw - 1); fr[key(c, rr)] = 3; intro.ch.push([c, rr, 3]); } }
    else if (kind === 'mega') { const S = sup ? BB.mega.superSizes : BB.mega.sizes, [w, h] = S[bbPick(R, sup ? BB.mega.superW : BB.mega.w)], c0 = Math.floor(R() * (C - w + 1)), r0 = Math.floor(R() * (Rw - h + 1)); intro.mega = [c0, r0, w, h]; for (let c = c0; c < c0 + w; c++) for (let r = r0; r < r0 + h; r++) up(c, r, intro.ch); }
    else if (kind === 'saw') { const n0 = sup ? 4 : 2, pool = cells.slice(); for (let i = 0; i < n0; i++) { const [c, r] = pool.splice(Math.floor(R() * pool.length), 1)[0]; up(c, r, intro.ch); } }
    if (sup && kind !== 'stone' && kind !== 'mega') { const pool = cells.filter(([a, b]) => !fr[key(a, b)]); for (let i = 0; i < 3 && pool.length; i++) { const [c, r] = pool.splice(Math.floor(R() * pool.length), 1)[0]; up(c, r, intro.ch); } }
    let total = BB.spins, i = 0; const q = stoneMode ? BB.stoneQ : BB.q; const rounds = [];
    while (i < total && i < 40) { i++; const ch = [], hats = []; let saws = null;
      for (const [c, r] of cells) if (R() < q) hats.push([c, r]);
      for (const [c, r] of hats) up(c, r, ch);
      if (kind === 'saw') { const n = bbPick(R, BB.saw.per) + (sup ? 1 : 0); saws = []; for (let s = 0; s < n; s++) { const c = Math.floor(R() * C), r = Math.floor(R() * Rw); saws.push([c, r]); for (let x = c; x < C; x++) up(x, r, ch); } }
      const add = hats.length >= BB.extraAt && total < BB.maxSpins ? 1 : 0; total += add; rounds.push({ hats, saws, ch, add, left: total - i }); }
    const reveal = []; let x = 0;
    for (const [k, l] of Object.entries(fr)) { const L = BB.lv[l], jk = l === 3 ? Object.keys(L.jp) : [], w = [...L.w, ...jk.map(j => L.jp[j])], j = bbPick(R, w); let v, jpk = null; if (j < L.v.length) v = L.v[j]; else { jpk = jk[j - L.v.length]; v = jp(jpk); } const [c, rr] = k.split(',').map(Number); reveal.push([c, rr, l, v, jpk]); x += v; }
    reveal.sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]); // the bear smashes twigs first, stone last: the big prizes come at the end
    return { type: 'build', kind, sup: !!sup, C, Rw, intro, rounds, reveal, x: slR2(x), jps: reveal.filter(a => a[4]).map(a => a[4]) }; }
  function bbBonus(R, g) { const jp = bbJp; const hats = [], acorns = []; g.forEach((col, c) => col.forEach((v, r) => { if (v === 'eng') hats.push([c, r]); if (v === 'dozer') acorns.push([c, r]); }));
    if (acorns.length >= 3) { const spins = []; for (let s = 0; s < 3; s++) { const W = s ? BB.swheel : BB.wheel, i = bbPick(R, W.w); spins.push({ i, seg: W.seg[i], sup: s > 0 }); if (W.seg[i] !== 'upgrade') break; }
      const last = spins[spins.length - 1]; if (BB.jp[last.seg]) return { type: 'build', wheel: spins, kind: 'jp', jp: last.seg, x: jp(last.seg), jps: [last.seg] };
      const b = bbBuild(R, last.seg, last.sup, acorns); b.wheel = spins; return b; }
    if (hats.length >= BB.need) return bbBuild(R, 'build', false, hats);
    return null; }
  const casinoMax = n => Math.max(CASINO.min, Math.min(CASINO.maxAbs, Math.floor(Math.max(0, n.cash || 0)))); // one table limit for every game: $5B, or what you have
  const cardOf = r => { const v = 1 + Math.floor(r() * 13), s = '♠♥♦♣'[Math.floor(r() * 4)]; return { v, s }; }; // an endless shoe: no deck to count, nothing hidden to peek at
  const bjVal = cs => { let t = 0, a = 0; for (const c of cs) { const x = c.v > 10 ? 10 : c.v; t += x; if (x === 1) a++; } while (a > 0 && t + 10 <= 21) { t += 10; a--; } return t; };
  function casinoBet(W, n, bet) {
    const b = Math.floor(Number(bet)); if (!Number.isFinite(b) || b < CASINO.min) fail(`The minimum bet is ${money(CASINO.min)}.`);
    const mx = W && W._ncMax != null ? Math.max(CASINO.min, Math.min(+W._ncMax || 0, Math.floor(Math.max(0, n.cash || 0)))) : casinoMax(n); /* Dec 12: at a nation casino the owner sets the table limit (up to $50B); the server passes it in */ if (b > mx) fail(`The table limit is ${money(mx)}${mx < CASINO.maxAbs ? ' (what you have in your treasury)' : ''}.`);
    if ((n.cash || 0) < b) fail('You do not have that much money.');
    const cs = n.casino = n.casino || { played: 0, wagered: 0, net: 0, best: 0, hist: [] }; cs.win = (cs.win || []).filter(t => W.now - t < 60e3);
    if (cs.win.length >= CASINO.perMin) fail('The croupier needs a moment. Try again in a few seconds.'); cs.win.push(W.now); return b;
  }
  function casinoSettle(W, u, game, bet, pay, detail, nz, ex) { // pay = total returned to the player (0 = lost the bet)
    const n = W.A[u], cs = n.casino;
    // the tables jackpot: every game except slots (which has its own) feeds one pot with 1% of each stake; any settled bet can win it, with the same odds as the slots jackpot
    if (game !== 'slots' && W.czJ2 && !n.ai && !NOADM && bet > 0) { const J = W.czJ2, GN = { bj: 'blackjack', roulette: 'roulette', dice: 'high-low dice', bac: 'baccarat', vp: 'video poker', craps: 'craps', crash: 'crash' }[game] || game; J.pot = Math.max(CASINO.jp.seed, J.pot || 0) + bet * CASINO.jp.feed;
      if (Math.random() < Math.min(CASINO.jp.maxP, bet / CASINO.jp.per)) { const jp = Math.floor(J.pot); J.pot = CASINO.jp.seed; J.last = { u, name: n.name, amt: jp, t: W.now, m: GN }; J.hits = (J.hits || 0) + 1; J.paid = (J.paid || 0) + jp; pay += jp; detail = `${detail} · JACKPOT`; ex = { ...(ex || {}), jp }; W.czHit = (W.czHit || 0) + jp;
        news(W, u, `💰 JACKPOT! ${n.name} just won the World Casino tables jackpot of ${moneyS(jp)} at ${GN}.`); note(W, u, 'economy', `💰 JACKPOT! You won the tables jackpot: ${moneyS(jp)} is in your treasury.`); } }
    const fr = !!(ex && ex.free), net0 = pay - bet; nz = nz || (W.fairNonce != null ? [W.fairNonce] : null); n.cash += net0; const net = fr ? pay : net0, bt = fr ? 0 : bet; cs.played++; cs.wagered += bt; cs.net += net; if (net > cs.best) cs.best = net; (W.casinoEv = W.casinoEv || []).push({ u, g: game, bet: bt, net, d: detail, t: W.now, m: ex && ex.m, jp: (ex && ex.jp) || 0, free: fr || undefined });
    cs.hist = [{ t: W.now, g: game, bet: bt, net, d: detail, nz: nz || undefined, fh: W.fairHash ? W.fairHash.slice(0, 16) : undefined }, ...(cs.hist || [])].slice(0, 12);
    if (net >= 5e6 && (game === 'slots' || net >= 2e7)) news(W, u, `🎰 ${n.name} just won ${moneyS(net)} at the World Casino (${({ bj: 'blackjack', roulette: 'roulette', slots: 'slots', dice: 'high-low dice', bac: 'baccarat', vp: 'video poker', craps: 'craps', crash: 'crash' })[game]}).`);
    touch(W, u); return net;
  }
  // the shared jackpot and the weekly tournament live with the server (W.czJ, W.czT); without them slots work exactly as before
  function slPools(W, u, n, mk, bet, mult, R) { const J = W.czJ, T = W.czT, M = CASINO.machines[mk]; let jp = 0; if (n.ai || NOADM) return 0; // no shared jackpot or tournament during a season: season bets neither feed nor win them
    if (J) { J.pot = Math.max(CASINO.jp.seed, J.pot || 0) + bet * CASINO.jp.feed; if (R() < Math.min(CASINO.jp.maxP, bet / CASINO.jp.per)) { jp = Math.floor(J.pot); J.pot = CASINO.jp.seed; J.last = { u, name: n.name, amt: jp, t: W.now, m: M.n }; J.hits = (J.hits || 0) + 1; J.paid = (J.paid || 0) + jp; news(W, u, `💰 JACKPOT! ${n.name} just won the World Casino jackpot of ${moneyS(jp)} on ${M.n}.`); } }
    if (T) { T.top = T.top || {}; T.pool = Math.max(CASINO.tour.seed, T.pool || 0) + bet * CASINO.tour.feed; if (bet >= CASINO.tour.minBet && mult > ((T.top[u] || {}).x || 0)) T.top[u] = { x: mult, amt: Math.floor(bet * mult), m: M.n, t: W.now, name: n.name }; }
    return jp; }
  function casino(W, u, c, rng) { W.czHit = 0; const r = casino0(W, u, c, rng); if (W.czHit && r) { if (r.casino) r.casino.jp = W.czHit; r.msg = `💰 JACKPOT! You won the ${moneyS(W.czHit)} tables jackpot. ${r.msg || ''}`; } W.czHit = 0; return r; }
  function casino0(W, u, c, rng) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); const R = rng || Math.random, g = String(c.g || '');
    if (n.crash && g !== 'crash') { const r0 = crashResolve(W, u, false); if (r0.alive) fail('Your crash round is still running. Cash out or wait for it to end.'); }
    if (g === 'bj') {
      const a = String(c.a || 'deal');
      if (a === 'deal') { if (n.bj) fail('Finish your current hand first.'); const bet = casinoBet(W, n, c.bet); n.cash -= bet; n.bj = { bet, p: [cardOf(R), cardOf(R)], d: [cardOf(R)], t: W.now, nz: W.fairNonce != null ? [W.fairNonce] : undefined };
        if (bjVal(n.bj.p) === 21) return bjEnd(W, u, R, true); touch(W, u); return { msg: 'Cards dealt.', casino: { g: 'bj', bj: n.bj, pv: bjVal(n.bj.p) } }; }
      const h = n.bj; if (!h) fail('Deal a new hand first.'); if (W.fairNonce != null && ['hit', 'double', 'stand', 'split'].includes(a)) h.nz = [...(h.nz || []), W.fairNonce];
      if (a === 'split') { // two cards of the same value become two hands, each with the original bet; split aces take one card each
        if (h.hands) fail('You can only split once per round.'); const cv = c => c.v > 10 ? 10 : c.v;
        if (h.p.length !== 2 || cv(h.p[0]) !== cv(h.p[1])) fail('You can only split your first two cards when they have the same value.');
        if (n.cash < h.bet) fail('You do not have enough money to split.'); n.cash -= h.bet;
        h.hands = [{ p: [h.p[0], cardOf(R)], bet: h.bet, dbl: 0 }, { p: [h.p[1], cardOf(R)], bet: h.bet, dbl: 0 }]; h.cur = 0; h.aces = h.p[0].v === 1; h.p = h.hands[0].p;
        if (h.aces) return bjEnd(W, u, R); if (bjVal(h.p) === 21) return bjNext(W, u, R);
        touch(W, u); return { msg: 'Split into two hands. Playing hand 1.', casino: { g: 'bj', bj: h, pv: bjVal(h.p) } }; }
      if (h.hands) { const hd = h.hands[h.cur]; h.p = hd.p; // a split round: play the current hand
        if (a === 'hit') { h.p.push(cardOf(R)); if (bjVal(h.p) >= 21) return bjNext(W, u, R); touch(W, u); return { msg: 'Hit.', casino: { g: 'bj', bj: h, pv: bjVal(h.p) } }; }
        if (a === 'double') { if (h.p.length !== 2) fail('You can only double down on your first two cards.'); if (n.cash < hd.bet) fail('You do not have enough money to double.'); n.cash -= hd.bet; hd.bet *= 2; hd.dbl = 1; h.p.push(cardOf(R)); return bjNext(W, u, R); }
        if (a === 'stand') return bjNext(W, u, R);
        fail('Unknown move.'); }
      if (a === 'hit') { h.p.push(cardOf(R)); if (bjVal(h.p) > 21) return bjEnd(W, u, R); if (bjVal(h.p) === 21) return bjEnd(W, u, R); touch(W, u); return { msg: 'Hit.', casino: { g: 'bj', bj: h, pv: bjVal(h.p) } }; }
      if (a === 'double') { if (h.p.length !== 2) fail('You can only double down on your first two cards.'); if (n.cash < h.bet) fail('You do not have enough money to double.'); n.cash -= h.bet; h.bet *= 2; h.dbl = 1; h.p.push(cardOf(R)); return bjEnd(W, u, R); }
      if (a === 'stand') return bjEnd(W, u, R);
      fail('Unknown move.');
    }
    if (g === 'roulette') { // one spin, any number of spots: straight-up numbers pay 36×, outside bets 2×
      const OUT = ['red', 'black', 'odd', 'even', 'low', 'high'], okPick = p => /^\d+$/.test(p) ? +p >= 0 && +p <= 36 : OUT.includes(p);
      let bets = Array.isArray(c.bets) ? c.bets.slice(0, 43).map(b => ({ pick: String(b && b.pick), bet: Math.floor(Number(b && b.bet)) })) : [{ pick: String(c.pick), bet: Math.floor(Number(c.bet)) }];
      if (!bets.length) fail('Place at least one bet.'); { const m = {}; for (const b of bets) { if (!okPick(b.pick)) fail('Pick a number from 0 to 36 or an outside bet.'); if (!(b.bet >= CASINO.min)) fail(`The minimum bet on each spot is ${money(CASINO.min)}.`); m[b.pick] = (m[b.pick] || 0) + b.bet; } bets = Object.entries(m).map(([pick, bet]) => ({ pick, bet })); }
      const total = bets.reduce((a, b) => a + b.bet, 0), bet = casinoBet(W, n, total), x = Math.floor(R() * 37), col = x === 0 ? 'green' : CASINO.reds.includes(x) ? 'red' : 'black';
      const hit = p => /^\d+$/.test(p) ? x === +p : x !== 0 && (p === col || (p === 'odd' && x % 2 === 1) || (p === 'even' && x % 2 === 0) || (p === 'low' && x <= 18) || (p === 'high' && x >= 19));
      let pay = 0; for (const b of bets) { b.win = hit(b.pick); if (b.win) pay += b.bet * (/^\d+$/.test(b.pick) ? 36 : 2); }
      const net = casinoSettle(W, u, 'roulette', bet, pay, `${x} ${col}`), win = pay > 0, many = bets.length > 1;
      return { msg: `${x} ${col}${win ? '!' : '.'} ${net > 0 ? 'You win ' + moneyS(net) : net === 0 ? 'You break even' : many && win ? `${moneyS(pay)} back from ${moneyS(bet)} staked: you lose ${moneyS(-net)}` : 'You lose ' + moneyS(bet)}.`, casino: { g: 'roulette', x, col, win, net, pick: many ? null : bets[0].pick, bets, total: bet, pay } };
    }
    if (g === 'slots') {
      // free spins (from a Casino Vault box): the house puts up the stake, every win is the player's
      const free = !!c.free && !n.ai && n.fsp && n.fsp.n > 0; let bet; if (free) { bet = Math.max(CASINO.min, Math.floor(n.fsp.bet)); n.fsp.n--; n.cash += bet; if (!n.fsp.n) delete n.fsp; } else bet = casinoBet(W, n, c.bet);
      const mk = has(CASINO.machines, String(c.m || '')) ? String(c.m) : 'liberty', M = CASINO.machines[mk], fx = free ? { free: 1 } : {};
      if (M.kind === 'video') { const o = slVideo(M, R), jp = slPools(W, u, n, mk, bet, o.mult, R), pay = Math.floor(bet * o.mult) + jp, net = casinoSettle(W, u, 'slots', bet, pay, `${free ? 'FREE SPIN · ' : ''}${M.n}${o.bonus ? ' · bonus' : ''} · ${o.mult}×${jp ? ' · JACKPOT' : ''}`, null, { m: mk, jp, ...fx });
        const bo = o.bonus && (o.bonus.sub || o.bonus), bt = !o.bonus ? '' : bo.type === 'hold' ? ` Hold and win: ${bo.n} coins${bo.grand ? ' filled the screen for the GRAND jackpot and' : ''} paid ${bo.x}× your stake${bo.jps.length ? ` (with the ${bo.jps.join(', ')} jackpot${bo.jps.length > 1 ? 's' : ''})` : ''}.` : bo.type === 'build' ? (bo.kind === 'jp' ? ` Bonus: the wheel landed on the ${bo.jp} jackpot: ${bo.x}× your stake.` : ` Bonus: ${{ build: 'Free spins', saw: 'Saw Blitz', stone: 'Stone Lodges', mega: 'Mega Beaver' }[bo.kind]}${bo.sup ? ' (super)' : ''} built ${bo.reveal.length} lodge${bo.reveal.length === 1 ? '' : 's'} worth ${bo.x}× your stake${bo.jps.length ? ` (with the ${bo.jps.join(', ')} jackpot${bo.jps.length > 1 ? 's' : ''})` : ''}.`) : bo.type === 'free' ? `${o.scx ? ` The bonus symbols paid ${o.scx}×.` : ''} Bonus: ${bo.spins.length} free spins paid ${bo.x}× your stake.` : bo.type === 'pick' ? ` Bonus: ${bo.picks.length} safes held ${bo.x}× your stake.` : bo.type === 'crate' ? ` Bonus: the chest held ${bo.x}× your stake.` : ` Bonus: the wheel paid ${o.bonus.x}× your stake.`;
        const nw = o.frames.reduce((t, f) => t + f.wins.length, 0), cas = o.frames.length - 1; return { msg: (jp ? `💰 JACKPOT! You won the ${moneyS(jp)} jackpot. ` : '') + (o.mult > 0 ? `${nw ? `${nw} win${nw > 1 ? 's' : ''}${cas > 0 && nw ? (M.xwild ? ` with ${cas} respin${cas > 1 ? 's' : ''}` : ` over ${cas} cascade${cas > 1 ? 's' : ''}`) : ''}.` : 'No win on the reels.'}${bt} ${net > 0 ? `You win ${moneyS(net)}` : net === 0 ? 'Your stake is returned' : `${moneyS(pay)} back`} (${o.mult}×).` : 'No win.'), casino: { g: 'slots', m: mk, grid: o.grid, wins: o.wins, frames: o.frames, x: o.x, sc: o.sc, scx: o.scx || 0, bonus: o.bonus, mult: o.mult, net, jp } }; }
      const o = slReel3(M, R), sy = o.reels, mult = o.mult, nm = sy.map(x => M.name[M.sym.indexOf(x)]), jp = slPools(W, u, n, mk, bet, mult, R), pay = Math.floor(bet * mult) + jp, net = casinoSettle(W, u, 'slots', bet, pay, (free ? 'FREE SPIN · ' : '') + (M.n + ' · ') + nm.join(' · ') + (jp ? ' · JACKPOT' : ''), null, { m: mk, jp, ...fx });
      const what = o.kind === 'jackpot' ? 'Three wilds: the jackpot!' : o.kind === 'three' ? (o.wilds ? `${nm.find(x => x !== 'Wild')}s with ${o.wilds} wild${o.wilds > 1 ? 's' : ''} (×${Math.pow(M.wildX, o.wilds)}).` : `Three ${nm[0].toLowerCase()}s.`) : '';
      return { msg: (jp ? `💰 JACKPOT! You won the ${moneyS(jp)} jackpot. ` : '') + (o.kind === 'two' ? (pay > bet ? `Two cherries. ${moneyS(pay)} back.` : 'Two cherries. You get your stake back.') : mult ? `${what} You win ${moneyS(net)} (${mult}×).` : `${nm.join(', ')}. No win.`), casino: { g: 'slots', m: mk, reels: sy, mult, net, kind: o.kind || '', jp } };
    }
    if (g === 'dice') {
      const pick = String(c.pick); if (!['low', 'seven', 'high'].includes(pick)) fail('Choose low, seven or high.'); const bet = casinoBet(W, n, c.bet), d1 = 1 + Math.floor(R() * 6), d2 = 1 + Math.floor(R() * 6), t = d1 + d2;
      const hit = (pick === 'low' && t < 7) || (pick === 'high' && t > 7) || (pick === 'seven' && t === 7), pay = hit ? Math.floor(bet * (pick === 'seven' ? CASINO.dice.seven : CASINO.dice.hl)) : 0, net = casinoSettle(W, u, 'dice', bet, pay, `${d1}+${d2}`);
      return { msg: hit ? `${d1} + ${d2} = ${t}. You win ${moneyS(net)}!` : `${d1} + ${d2} = ${t}. You lose ${moneyS(bet)}.`, casino: { g: 'dice', d: [d1, d2], t, win: hit, net, pick } };
    }
    if (g === 'bac') { // baccarat with the standard third-card rules
      const pick = String(c.pick); if (!['player', 'banker', 'tie'].includes(pick)) fail('Bet on Player, Banker or Tie.'); const bet = casinoBet(W, n, c.bet);
      const P = [cardOf(R)], B = [cardOf(R)]; P.push(cardOf(R)); B.push(cardOf(R)); let pv = bacVal(P), bv = bacVal(B);
      if (pv < 8 && bv < 8) { let p3 = null; if (pv <= 5) { const c3 = cardOf(R); P.push(c3); p3 = c3.v >= 10 ? 0 : c3.v; pv = bacVal(P); }
        const draw = p3 === null ? bv <= 5 : bv <= 2 || (bv === 3 && p3 !== 8) || (bv === 4 && p3 >= 2 && p3 <= 7) || (bv === 5 && p3 >= 4 && p3 <= 7) || (bv === 6 && (p3 === 6 || p3 === 7));
        if (draw) { B.push(cardOf(R)); bv = bacVal(B); } }
      const res = pv > bv ? 'player' : bv > pv ? 'banker' : 'tie', pay = res === pick ? Math.floor(bet * CASINO.bac[pick]) : res === 'tie' ? bet : 0, net = casinoSettle(W, u, 'bac', bet, pay, `Player ${pv} · Banker ${bv}`);
      return { msg: `Player ${pv}, Banker ${bv}: ${res === 'tie' ? 'a tie' : (res === 'player' ? 'Player' : 'Banker') + ' wins'}. ${net > 0 ? 'You win ' + moneyS(net) : net < 0 ? 'You lose ' + moneyS(-net) : 'Your bet is returned'}.`, casino: { g: 'bac', P, B, pv, bv, res, pick, win: net > 0, push: net === 0, net } };
    }
    if (g === 'vp') { // video poker, Jacks or Better: one 52-card deck, hold what you like, draw once
      const a = String(c.a || 'deal'), key = x => x.v + x.s, SU = '♠♥♦♣', fresh = taken => { for (;;) { const x = { v: 1 + Math.floor(R() * 13), s: SU[Math.floor(R() * 4)] }; if (!taken.has(key(x))) { taken.add(key(x)); return x; } } };
      if (a === 'deal') { if (n.vp) fail('Finish your current hand first.'); const bet = casinoBet(W, n, c.bet); n.cash -= bet; const tk = new Set(), h = [0, 1, 2, 3, 4].map(() => fresh(tk)); n.vp = { bet, h, t: W.now, nz: W.fairNonce != null ? [W.fairNonce] : undefined }; touch(W, u); return { msg: 'Cards dealt. Choose which to hold, then draw.', casino: { g: 'vp', vp: n.vp, rank: vpRank(h) } }; }
      if (a === 'draw') { const v = n.vp; if (!v) fail('Deal a new hand first.'); const hold = Array.isArray(c.hold) ? c.hold.slice(0, 5).map(x => !!x) : [], tk = new Set(v.h.map(key)), was = v.h.slice(), h = v.h.map((x, i) => hold[i] ? x : fresh(tk)); // new cards come from the 47 left in the deck
        delete n.vp; const rank = vpRank(h), mult = rank ? CASINO.vp.pay[rank] : 0, pay = Math.floor(v.bet * mult); n.cash += v.bet; const net = casinoSettle(W, u, 'vp', v.bet, pay, rank ? CASINO.vp.name[rank] : 'No pair', [...(v.nz || []), ...(W.fairNonce != null ? [W.fairNonce] : [])]);
        return { msg: rank ? `${CASINO.vp.name[rank]}. ${net > 0 ? 'You win ' + moneyS(net) : 'Your bet is returned'} (${mult}×).` : `No winning hand. You lose ${moneyS(v.bet)}.`, casino: { g: 'vp', h, was, hold: [0, 1, 2, 3, 4].map(i => !!hold[i]), rank, mult, net, bet: v.bet, done: 1 } }; }
      fail('Unknown move.');
    }
    if (g === 'craps') { // pass / don't pass with odds, plus the one-roll field bet
      const a = String(c.a || ''), CR = CASINO.craps, roll = () => [1 + Math.floor(R() * 6), 1 + Math.floor(R() * 6)], cr = n.craps;
      if (a === 'field') { const bet = casinoBet(W, n, c.bet), d = roll(), t = d[0] + d[1], x = CR.field[t] || 0, net = casinoSettle(W, u, 'craps', bet, Math.floor(bet * x), `Field · ${d[0]}+${d[1]}`);
        return { msg: `${d[0]} + ${d[1]} = ${t}. ${x ? 'The field wins: ' + moneyS(net) + '.' : 'The field loses ' + moneyS(bet) + '.'}`, casino: { g: 'craps', a: 'field', d, t, win: x > 0, net, cr: n.craps || null } }; }
      if (a === 'pass' || a === 'dont') { if (cr) fail('Finish your current round first.'); const bet = casinoBet(W, n, c.bet), d = roll(), t = d[0] + d[1], nat = t === 7 || t === 11, crap = t === 2 || t === 3 || t === 12;
        if (nat || crap) { const x = a === 'pass' ? (nat ? 2 : 0) : nat ? 0 : t === 12 ? 1 : 2, net = casinoSettle(W, u, 'craps', bet, bet * x, `${a === 'pass' ? 'Pass' : "Don't pass"} · come-out ${t}`);
          return { msg: `Come-out roll: ${d[0]} + ${d[1]} = ${t}. ${net > 0 ? 'You win ' + moneyS(net) : net < 0 ? 'You lose ' + moneyS(bet) : 'Twelve is a push: your bet is returned'}.`, casino: { g: 'craps', a, d, t, done: 1, win: net > 0, push: net === 0, net, side: a } }; }
        n.cash -= bet; n.craps = { side: a, bet, point: t, odds: 0, rolls: [d], t: W.now, nz: W.fairNonce != null ? [W.fairNonce] : undefined }; touch(W, u);
        return { msg: `Come-out roll: ${d[0]} + ${d[1]}. The point is ${t}.`, casino: { g: 'craps', a, d, t, cr: n.craps } }; }
      if (!cr) fail('Place a pass or don\'t pass bet first.');
      if (a === 'odds') { const amt = Math.floor(Number(c.bet)), room = cr.bet * CR.oddsX - cr.odds; if (!(amt >= 1)) fail('Choose how much to put behind your bet.'); if (amt > room) fail(room > 0 ? `You can add up to ${money(room)} more in odds (${CR.oddsX}× your bet).` : 'Your odds bet is already at the limit.'); if (n.cash < amt) fail('You do not have that much money.');
        n.cash -= amt; cr.odds += amt; touch(W, u); return { msg: `${moneyS(amt)} in odds placed. Odds pay at the true chance, with no house edge.`, casino: { g: 'craps', a, cr } }; }
      if (a === 'roll') { const d = roll(), t = d[0] + d[1]; if (W.fairNonce != null) cr.nz = [...(cr.nz || []), W.fairNonce].slice(-30); cr.rolls = [...cr.rolls, d].slice(-12);
        if (t !== cr.point && t !== 7) { touch(W, u); return { msg: `${d[0]} + ${d[1]} = ${t}. Roll again: the point is ${cr.point}.`, casino: { g: 'craps', a, d, t, cr } }; }
        delete n.craps; const made = t === cr.point, won = cr.side === 'pass' ? made : !made, tot = cr.bet + cr.odds, pay = won ? Math.floor(cr.bet * 2 + cr.odds * (1 + CR[cr.side][cr.point])) : 0; n.cash += tot;
        const net = casinoSettle(W, u, 'craps', tot, pay, `${cr.side === 'pass' ? 'Pass' : "Don't pass"} · point ${cr.point} ${made ? 'made' : 'seven out'}`, cr.nz);
        return { msg: `${d[0]} + ${d[1]} = ${t}. ${made ? 'The point is made' : 'Seven out'}: ${won ? 'you win ' + moneyS(net) : 'you lose ' + moneyS(tot)}.`, casino: { g: 'craps', a, d, t, done: 1, win: won, net, side: cr.side, point: cr.point } }; }
      fail('Unknown move.');
    }
    if (g === 'crash') { // a multiplier climbs until it crashes; cash out before it does
      const a = String(c.a || 'start'), CC = CASINO.crash;
      if (a === 'start') { if (n.crash) { const r0 = crashResolve(W, u, false); if (r0.alive) fail('Your current round is still running.'); }
        const bet = casinoBet(W, n, c.bet), auto = Number(c.auto) >= 1.01 ? Math.min(CC.max, Math.floor(Number(c.auto) * 100) / 100) : 0, r0 = R(); n.cash -= bet;
        n.crash = { bet, t: W.now, auto, nz: W.fairNonce != null ? W.fairNonce : undefined }; if (!W.fairAt) n.crash.cp = crashPoint(r0); // the crash point is never stored where the player could read it: it is recomputed from the secret seed
        touch(W, u); return { msg: 'Round started.', casino: { g: 'crash', start: 1, t: W.now, auto, bet, alive: true } }; }
      if (!n.crash) fail('Start a round first.'); if (a !== 'cash' && a !== 'peek') fail('Unknown move.');
      const r = crashResolve(W, u, a === 'cash'); return { msg: r.alive ? '' : r.win ? `Cashed out at ${r.m.toFixed(2)}×. You win ${moneyS(r.net)}.` : `Crashed at ${r.cp.toFixed(2)}×. You lose ${moneyS(r.bet)}.`, casino: { g: 'crash', ...r } };
    }
    fail('Unknown game.');
  }
  const bacVal = cs => cs.reduce((t, c) => t + (c.v >= 10 ? 0 : c.v), 0) % 10;
  function vpRank(h) { const vs = h.map(c => c.v).sort((a, b) => a - b), cnt = {}; for (const v of vs) cnt[v] = (cnt[v] || 0) + 1; const cs = Object.values(cnt).sort((a, b) => b - a), flush = h.every(c => c.s === h[0].s);
    const uniq = cs.length === 5, wheelHi = uniq && vs.join() === '1,10,11,12,13', straight = uniq && (vs[4] - vs[0] === 4 || wheelHi);
    if (straight && flush) return wheelHi ? 'royal' : 'sflush'; if (cs[0] === 4) return 'quads'; if (cs[0] === 3 && cs[1] === 2) return 'full'; if (flush) return 'flush'; if (straight) return 'straight'; if (cs[0] === 3) return 'trips'; if (cs[0] === 2 && cs[1] === 2) return 'twopair';
    if (cs[0] === 2) { const pv = +Object.keys(cnt).find(k => cnt[k] === 2); if (pv === 1 || pv >= 11) return 'jacks'; } return ''; }
  const crashPoint = r => { const CC = CASINO.crash, x = CC.rtp / (1 - Math.min(r, .999999)); return x < 1 ? 1 : Math.min(CC.max, Math.floor(x * 100) / 100); }; // 6% of rounds crash at once; the chance of reaching m× is 0.94 / m
  const crashAt = (W, cr) => Math.min(CASINO.crash.max, Math.floor(Math.exp(CASINO.crash.k * Math.max(0, W.now - cr.t) / 1000) * 100) / 100);
  function crashResolve(W, u, cash) { const n = W.A[u], cr = n.crash, cp = cr.cp != null ? cr.cp : crashPoint(W.fairAt(cr.nz)()), now = crashAt(W, cr), top = Math.min(cr.auto || CASINO.crash.max, CASINO.crash.max);
    let m = 0; if (top <= cp && now >= top) m = top; else if (cash && now < cp) m = now; else if (now < cp) return { alive: true, m: now, t: cr.t, bet: cr.bet, auto: cr.auto };
    delete n.crash; const pay = m ? Math.floor(cr.bet * m) : 0; n.cash += cr.bet; const net = casinoSettle(W, u, 'crash', cr.bet, pay, m ? `Cashed out ${m.toFixed(2)}× · crash ${cp.toFixed(2)}×` : `Crashed ${cp.toFixed(2)}×`, cr.nz != null ? [cr.nz] : null);
    return { alive: false, win: m > 0, m, cp, net, bet: cr.bet }; }
  function bjNext(W, u, R) { const h = W.A[u].bj; h.cur++; if (h.cur >= h.hands.length) return bjEnd(W, u, R); h.p = h.hands[h.cur].p; if (bjVal(h.p) === 21) return bjNext(W, u, R); touch(W, u); return { msg: `Playing hand ${h.cur + 1}.`, casino: { g: 'bj', bj: h, pv: bjVal(h.p) } }; }
  function bjEndSplit(W, u, R) { // settle both hands of a split round against one dealer hand
    const n = W.A[u], h = n.bj; delete n.bj; h.d.push(cardOf(R)); const dNat = bjVal(h.d) === 21;
    if (h.hands.some(x => bjVal(x.p) <= 21)) while (bjVal(h.d) < 17) h.d.push(cardOf(R)); const dv = bjVal(h.d); let net = 0; const out = [];
    h.hands.forEach((x, i) => { const pv = bjVal(x.p); let res, pay = 0;
      if (pv > 21) res = 'bust'; else if (dNat && h.d.length === 2) res = 'lose'; else if (dv > 21 || pv > dv) { res = 'win'; pay = x.bet * 2; } else if (pv === dv) { res = 'push'; pay = x.bet; } else res = 'lose';
      n.cash += x.bet; net += casinoSettle(W, u, 'bj', x.bet, pay, `${pv} vs ${dv}`, h.nz); x.res = res; out.push(`hand ${i + 1} ${({ win: 'wins', push: 'pushes', bust: 'busts', lose: 'loses' })[res]}`); });
    const res = net > 0 ? 'win' : net < 0 ? (h.hands.every(x => x.res === 'bust') ? 'bust' : 'lose') : 'push';
    return { msg: `${out.join(', ').replace(/^./, c => c.toUpperCase())}. Dealer ${dv > 21 ? 'busts' : 'has ' + dv}. ${net > 0 ? 'You win ' + moneyS(net) : net < 0 ? 'You lose ' + moneyS(-net) : 'You break even'}.`, casino: { g: 'bj', bj: { ...h, done: 1 }, pv: bjVal(h.hands[0].p), dv, res, net } };
  }
  function bjEnd(W, u, R, natural) {
    if (W.A[u].bj && W.A[u].bj.hands) return bjEndSplit(W, u, R);
    const n = W.A[u], h = n.bj; delete n.bj; const pv = bjVal(h.p); h.d.push(cardOf(R)); // the dealer's hole card is only drawn now
    const dNat = h.d.length === 2 && bjVal(h.d) === 21; let res, pay = 0;
    if (pv > 21) res = 'bust';
    else if (natural || (h.p.length === 2 && pv === 21)) { if (dNat) { res = 'push'; pay = h.bet; } else { res = 'blackjack'; pay = Math.floor(h.bet * 2.5); } }
    else { while (bjVal(h.d) < 17) h.d.push(cardOf(R)); const dv = bjVal(h.d); if (dNat) res = 'lose'; else if (dv > 21 || pv > dv) { res = 'win'; pay = h.bet * 2; } else if (pv === dv) { res = 'push'; pay = h.bet; } else res = 'lose'; }
    n.cash += h.bet; // the stake was held aside during the hand; settle it as a normal bet
    const net = casinoSettle(W, u, 'bj', h.bet, pay, `${pv} vs ${bjVal(h.d)}`, h.nz), dv = bjVal(h.d);
    const msg = res === 'blackjack' ? `Blackjack! You win ${moneyS(net)}.` : res === 'win' ? `You win ${moneyS(net)} (${pv} vs ${dv > 21 ? 'dealer bust' : dv}).` : res === 'push' ? `Push: ${pv} each. Your bet is returned.` : res === 'bust' ? `Bust with ${pv}. You lose ${moneyS(h.bet)}.` : `Dealer has ${dv}. You lose ${moneyS(h.bet)}.`;
    return { msg, casino: { g: 'bj', bj: { ...h, done: 1 }, pv, dv, res, net } };
  }
  // ---------- passive simulation (every 10 real minutes) ----------
  function tickOnce(W, u, rng) { if (tpOn(W)) { try { tpSync(W, u, null, true); } catch (e) {} }
    const n = W.A[u], hs = hexesOf(W, u), p = production(W, u), c = consumption(n), g = GOV[n.gov], w = wars(W, u).filter(v => !(W.A[v] && W.A[v].ai && W.A[v].ai.boss)).length, b = budget(n);
    const pre = { ...n.res }; for (const r in p) n.res[r] += p[r] - c[r]; storeStep(W, u, p, c, pre);
    { const net = (p.food || 0) - (c.food || 0), hl = net < 0 ? (n.res.food || 0) / -net / 6 : Infinity; // warn before the food runs out (people starve 1.5% every 10 minutes after that)
      if (!n.ai && hl > 0 && hl <= 2 && !((n.foodW || 0) > W.now - 6 * HOUR)) { n.foodW = W.now; note(W, u, 'economy', `🌾 Food runs out in about ${hl < 1 ? Math.max(10, Math.round(hl * 6) * 10) + ' minutes' : Math.round(hl * 10) / 10 + ' hours'}: your people eat ${num(Math.round(-net))} more food every 10 minutes than you produce. Buy food on the market or build up farmland. With no food, your population falls 1.5% every 10 minutes.`); } }
    n.cash += hs.filter(h => ['P', 'D'].includes(P[h].t) && h != n.cap).length * 2000 * W.cfg.income; finSync(W, n, 'prov');
    // government budget
    const spend = spendPerTick(n), domeK = domeUpkeep(W, n); n.cash -= spend + domeK; { const zk = sizeCostH(W, u) / 6; if (zk > 0) { n.cash -= zk; finAdd(W, n, 'size', -zk); } } { const sk = storeUpkeep(n) / 6; if (sk > 0) { n.cash -= sk; finAdd(W, n, 'develop', -sk); } } { const bs = (b.mil || 0) + (b.health || 0) + (b.edu || 0) + (b.infra || 0) || 1; for (const k of ['mil', 'health', 'edu', 'infra']) finAdd(W, n, 'bud_' + k, -spend * (b[k] || 0) / bs); finAdd(W, n, 'dome', -domeK); finSync(W, n, 'bud_other'); } n.spent = (n.spent || 0) * .993 + spend + domeK; n.rev = (n.rev || 0) * .993;
    // part of the tax take arrives on its own (about enough to cover normal spending); the Collect Taxes operation brings in the rest
    const autoTax = taxIncome(W, u) * AUTO_TAX; n.cash += autoTax; n.rev += autoTax; finSync(W, n, 'taxauto');
    // prestige units and wars cost money every hour
    const puK = puUpkeepH(W, n) / 6; if (puK > 0) { if (n.cash >= puK) { n.cash -= puK; n.spent += puK; } else { const k = Object.keys(n.pu).filter(x => PUNITS[x]).sort((a, b) => PUNITS[b].up - PUNITS[a].up)[0]; if (k) { n.pu[k]--; if (!n.pu[k]) delete n.pu[k]; note(W, u, 'war', `${PUNITS[k].ic} Your treasury could not pay the upkeep, so a ${PUNITS[k].n} was scrapped.`); log(n, `A ${PUNITS[k].n} was scrapped: the treasury could not pay its upkeep.`, W); } } }
    finSync(W, n, 'units');
    const warK = warCostH(W, u) / 6; if (warK > 0) { const pay = Math.max(0, Math.min(warK, n.cash)); n.cash -= pay; if (warK > pay) n.debt = (n.debt || 0) + (warK - pay); n.spent += warK; n.warSpent = (n.warSpent || 0) + warK; }
    finSync(W, n, 'warcost');
    const milFund = spend * b.mil / 100, need = upkeep(W, n), ratio = need > 0 ? milFund / need : 2;
    if (ratio >= 1) n.morale = clamp(n.morale + Math.min(2, (ratio - 1) * 4 + .5), 0, 100);
    else { n.morale = clamp(n.morale - 6 * (1 - ratio), 0, 100); if (n.morale < 30) { n.troops = Math.floor(n.troops * (1 - .02 * (1 - ratio))); } }
    const pctGdp = k => b.spend * b[k] / 100;
    const drift = (k, tgt, rate) => { n[k] = n[k] + (clamp(tgt, 0, 100) - n[k]) * rate; };
    drift('health', pctGdp('health') * 12 + fxAdd(n, 'health') + W.m.health, .03); drift('edu', pctGdp('edu') * 15 + fxAdd(n, 'edu'), .03); drift('iq', pctGdp('infra') * 14 + soft(n.infra, 10) * 2, .03);
    // interest and bankruptcy
    const interest = n.debt * interestRate(W, n) / 100 / TICKS_PER_YEAR; if (interest > 0) { if (n.cash >= interest) n.cash -= interest; else n.debt += interest; } finSync(W, n, 'interest');
    if (n.debt > n.gdp * 2 || n.cash < -n.gdp * .2) {
      n.debt = Math.round(n.debt * .6); n.cash = Math.max(0, n.cash); n.stability = clamp(n.stability - 35, 0, 100); n.approval = clamp(n.approval - 25, 0, 100); n.gdp *= .8; n.infl = clamp(n.infl + 20, -2, 80); n.morale = clamp((n.morale || 50) - 15, 0, 100); n.defaulted = W.now; // defaulting is a disaster, never a cheap way out of debt
      news(W, u, `${n.name} has defaulted on its national debt. Its economy is in crisis.`); note(W, u, 'economy', `Your government has gone bankrupt and defaulted on its debt. Only 40% was written off, the economy crashed, and lenders will not lend for ${CREDIT.defaultH} hours.`);
    }
    const short = []; for (const r in n.res) if (n.res[r] < 0) { short.push(r); n.res[r] = 0; }
    const foodShort = short.includes('food'), goodsShort = short.includes('goods');
    if (short.includes('steel') && ((n.ships || 0) + (n.air || 0) + (n.tanks || 0)) > 0) { const lost = {}; for (const k of ['ships', 'air', 'tanks']) { const x = n[k] || 0, l = x > 0 ? Math.max(rng() < x * STEELUP.decay % 1 ? 1 : 0, Math.floor(x * STEELUP.decay)) : 0; if (l > 0) { n[k] = x - l; lost[k] = l; } }
      if (Object.keys(lost).length && (!n.steelWarn || W.now - n.steelWarn > STEELUP.warnH * HOUR)) { n.steelWarn = W.now; note(W, u, 'war', `🔧 Your steel has run out: warships, aircraft and tanks are falling into disrepair (about 1% an hour). Buy steel on the Economy page or set up auto-buy.`); } }
    // unemployment and inflation
    const deficit = (n.spent - n.rev) / Math.max(1, n.gdp) * TICKS_PER_YEAR / 144 * 100;
    const uT = 12 - soft(n.infra, 10) * .4 - n.edu * .04 - Math.min(5, traders(W, u).length) * .5 + w * 1.5 + (sanctioned(n) ? 4 : 0) + (n.infl > 10 ? 3 : 0) - (Math.min(b.spend, 30) - 15) * .15 + W.m.unemp + fxAdd(n, 'unemp');
    n.unemp = clamp(n.unemp + (clamp(uT, 1, 35) - n.unemp) * .05, 1, 40);
    const iT = 2 + Math.max(0, deficit) * .3 + debtRatio(n) * 3 + short.length * 2 - (n.tax - 20) * .05 + W.m.infl;
    n.infl = clamp(n.infl + (clamp(iT, -1, 60) - n.infl) * .04, -2, 80);
    // GDP
    n.gdp = n.gdp + (gdpTarget(W, u) - n.gdp) * .1;
    if (!n.gdpHist.length || W.now - n.gdpHist[n.gdpHist.length - 1].t >= HOUR) { n.gdpHist.push({ t: W.now, v: Math.round(n.gdp), p: Math.round(n.pop), m: Math.round(n.troops || 0), c: Math.round(n.cash || 0), a: Math.round(n.approval || 0), s: Math.round(n.stability || 0), w: Math.round(power(W, u)), h: hs.length, x: Math.round(taxIncome(W, u)) }); if (n.gdpHist.length > 48) n.gdpHist.shift(); }
    // population
    if (W.m.pandemic) n.pop *= 1 - .004 * W.m.pandemicCut * (1 - n.health / 100);
    // WAR DAMAGE LASTS: a sudden loss of 3% or more of the people (a nuke, fallout, a missile or bombing strike, a lost battle, a disaster) halves population regrowth for the next 24 hours
    if (n.popPk && n.pop < n.popPk * (1 - POPSLOW.drop)) { const was = (n.popSlow || 0) > W.now; n.popSlow = W.now + tq(W, POPSLOW.h * HOUR); if (!was && !n.ai) note(W, u, 'war', `🩹 Your population took heavy losses. It will regrow at half speed for the next ${POPSLOW.h} hours.`); }
    const popF = (n.popSlow || 0) > W.now ? POPSLOW.f : 1;
    if (foodShort && !n.ai && !((n.foodS || 0) > W.now - 2 * HOUR)) { n.foodS = W.now; note(W, u, 'war', `🌾 Your people are starving: your population falls 1.5% every 10 minutes until you have food. Buy food on the market now.`); }
    if (foodShort) n.pop *= .985; else if (n.approval > 35) n.pop = Math.min(Math.max(n.pop, popCap(W, u)), n.pop * (1 + .012 * (.5 + n.health / 100) * popF * (festOn(W, n) ? FEST.grow : shopsOn(n) ? SHOPS.grow : 1)));
    n.popPk = n.pop;
    if (n.cash < 0) n.morale = clamp(n.morale - 3, 0, 100);
    // public opinion
    const apT = 55 - (n.tax - 20) * 1.2 + g.ap - w * (n.gov === 'dem' ? 10 : n.gov === 'dic' ? 3 : 6) - (foodShort ? 15 : 0) - (goodsShort ? 8 : 0) - (sanctioned(n) ? 6 : 0) + Math.min(5, traders(W, u).length) * 1.5
      - Math.max(0, n.unemp - 6) * .8 - Math.max(0, n.infl - 4) * .5 + (n.health - 50) * .08 + (n.edu - 50) * .03 + W.m.apBonus + specSum(W, u).ap + fxAdd(n, 'ap') + CREDIT.ap[rating(W, n)] + (!goodsShort && shopsOn(n) ? SHOPS.ap : 0) + (festOn(W, n) ? FEST.ap : 0);
    n.approval = clamp(n.approval + (apT - n.approval) * .1, 0, 100);
    if (n.overC) delete n.overC; // (the old size upkeep is gone)
    let stT = 30 + n.approval * .5 + g.st + n.fort + (festOn(W, n) ? FEST.st : 0) + fxAdd(n, 'st') + CREDIT.st[rating(W, n)] - w * 5 - (n.aggr || 0) * .1 - Math.max(0, n.unemp - 10) * .5; if (n.tax > TAXDRAG.from && n.approval < TAXDRAG.apLow) stT = Math.min(stT, TAXDRAG.stBase + n.approval * 2); n.stability = clamp(n.stability + (stT - n.stability) * .08, 0, 100);
    n.aggr = Math.max(0, (n.aggr || 0) - W.m.aggrDecay); if (n.hitBy) for (const k of Object.keys(n.hitBy)) if (W.now - n.hitBy[k] > 48 * HOUR) delete n.hitBy[k]; if (n.cut) for (const k of Object.keys(n.cut)) if (n.cut[k] < W.now) delete n.cut[k]; if (n.rOff) for (const k of Object.keys(n.rOff)) if (!W.A[k] || W.now - n.rOff[k] >= ROFF_H * HOUR) delete n.rOff[k]; if (n.spec) for (const k of Object.keys(n.spec)) if (owner(W, +k) !== u) { delete n.spec[k]; W._ss = null; } if (n.csg && !(W.A[n.csg.v] && atWar(W, u, n.csg.v) && ((n.pu || {}).carrier || 0) > 0)) delete n.csg; if (n.basing) for (const k of Object.keys(n.basing)) if (!W.A[k] || !friendOf(W, u, k)) delete n.basing[k];
    if (nuked(W, n)) { n.pop *= .998; n.stability = clamp(n.stability - .2, 0, 100); }
    if (n.rad || n.rads) { const k = Math.min(RAD_MAX, radClouds(W, n).length); // each cloud drains on its own
      if (k) { n.pop *= Math.pow(.9993, k); n.stability = clamp(n.stability - .05 * k, 0, 100); n.approval = clamp(n.approval - .03 * k, 0, 100); }
      if (n.rads) { n.rads = n.rads.filter(r => r.until > W.now); if (!n.rads.length) delete n.rads; } if (n.rad && !(n.rad.until > W.now)) delete n.rad; }
    // (big empires no longer rebel for being big: size only costs money, via the size upkeep above)
    if (rogue(W, n)) { n.approval = clamp(n.approval - .1, 0, 100); n.stability = clamp(n.stability - .1, 0, 100); }
    if (n.stability < 25 && rng() < .05) { const lst = Object.keys(n.hexes).map(Number).filter(h => h != n.cap && owner(W, h) === u); if (lst.length) { const h = lst[Math.floor(rng() * lst.length)]; breakAway(W, u, h, 'fell to separatists, who declared independence'); } }
    if (n.gov !== 'dem' && n.stability < 12 && n.approval < 20 && rng() < .06) { const ks = Object.keys(GOV).filter(k => k !== n.gov); n.gov = ks[Math.floor(rng() * ks.length)]; n.cash *= .7; n.troops = Math.floor(n.troops * .85); n.stability = 45; n.approval = 50; if (n.gov === 'dem') n.nextElection = W.now + tq(W, W.cfg.electionH * HOUR); news(W, u, `Revolution in ${n.name}. The new regime is a ${GOV[n.gov].n}.`); note(W, u, 'economy', `Revolution! Your nation is now a ${GOV[n.gov].n}.`); }
    finSync(W, n, 'auto');
  }
  function election(W, u, rng) {
    const n = W.A[u];
    const vote = clamp(n.approval * .75 + 12 - n.unemp * .7 - Math.max(0, n.infl - 3) + (n.campaign || 0) + (n.rig || 0) + (rng() * 12 - 6), 3, 97);
    const v = Math.round(vote * 10) / 10; n.lastElection = { t: W.now, vote: v, won: vote >= 50 }; n.campaign = 0; n.rig = 0; n.nextElection = W.now + tq(W, W.cfg.electionH * HOUR);
    if (vote >= 50) { n.stability = clamp(n.stability + 8, 0, 100); n.approval = clamp(n.approval + 4, 0, 100); gainXP(W, u, 40); news(W, u, `${n.name}'s government was re-elected with ${v}% of the vote.`); note(W, u, 'election', `You won re-election with ${v}% of the vote!`); }
    else {
      n.stability = clamp(n.stability - 15, 0, 100); n.approval = 55; n.tax = 20; n.budget = { ...DEFBUDGET }; n.cd.gov = W.now + tq(W, 12 * HOUR);
      if (vote < 35) { n.cash *= .85; n.morale = clamp(n.morale - 15, 0, 100); news(W, u, `Landslide defeat in ${n.name}: the government won only ${v}% and a new administration has taken over.`); note(W, u, 'election', `Landslide defeat (${v}%). A new administration has reversed your policies and purged ministries.`); }
      else { news(W, u, `The government of ${n.name} lost its election with ${v}% of the vote. A coalition takes power.`); note(W, u, 'election', `You lost the election with ${v}%. The new coalition reset your tax rate and budget.`); }
    }
  }
  // Runs on the server about twice a minute for every nation.
  // conquered provinces stay restless for 24 hours. The garrison needed is 800 troops for each newly conquered province plus 200 for each settled one,
  // so a big empire is not asked for a giant army to hold one new province. The less of that garrison you have, the likelier new land rises up
  const GARRISON = 800, CONQ = { h: 24, need: 800, base: 200, p: .008 };
  const conqList = (W, u) => { const n = W.A[u], now = W ? W.now : Date.now(); return Object.entries((n && n.conq) || {}).filter(([h, c]) => now - c.t < CONQ.h * HOUR && owner(W, +h) === u).map(([h]) => +h); };
  const garrison = (W, u, extra) => { const n = W.A[u]; if (!n) return { need: 0, have: 0, ratio: 1, conq: 0 }; const cq = conqList(W, u).length + (extra || 0), held = hexesOf(W, u).length + (extra || 0), need = cq ? cq * CONQ.need + Math.max(0, held - cq) * CONQ.base : 0, have = Math.floor(n.troops || 0); return { need, have, ratio: need ? have / need : 1, conq: cq }; };
  function rebels(W, u, rng) {
    const n = W.A[u]; let any = false; const ratio = garrison(W, u).ratio;
    for (const [h, c] of Object.entries(n.conq || {})) {
      if (W.now - c.t > CONQ.h * HOUR || owner(W, h) !== u) { delete n.conq[h]; any = true; continue; }
      const p = CONQ.p * (1 - Math.min(1, ratio)) * (n.stability < 40 ? 1.5 : 1) * unrestF(W, u);
      if (p > 0 && rng() < p) {
        /* the land only returns to its former owner if that owner still borders it; otherwise it breaks away as free land */
        const back = c.from && W.A[c.from] && nbrs(+h).some(k => owner(W, +k) === c.from) ? c.from : null; if (!back) { breakAway(W, u, h, 'rose up against its new rulers'); delete n.conq[h]; any = true; continue; } delete n.hexes[h]; delete n.conq[h]; any = true;
        if (back) { xferDev(W, u, back, h, 1); W.A[back].hexes[h] = W.now; log(W.A[back], `${pname(h)} rose up against ${n.name} and rejoined your nation.`, W); note(W, back, 'attack', `${pname(h)} rebelled against ${n.name} and returned to you!`); touch(W, back); }
        W.OWN = computeOwn(W.A); n.stability = clamp(n.stability - 3, 0, 100);
        log(n, `Rebellion! ${pname(h)} rose up and ${back ? 'returned to ' + W.A[back].name : 'declared independence'}. Hold new land with a garrison: ${num(CONQ.need)} troops for each newly conquered province and ${num(CONQ.base)} for each other one.`, W);
        note(W, u, 'attack', `Rebellion in ${pname(h)} — the province ${back ? 'returned to ' + W.A[back].name : 'broke away'}.`);
        news(W, u, `${pname(h)} rebelled against ${n.name}${back ? ' and rejoined ' + W.A[back].name : ''}.`);
      }
    }
    return any;
  }
  function rogueCheck(W, u) {
    const n = W.A[u]; if (!n) return false;
    if ((n.aggr || 0) >= ROGUE_AT) {
      const was = rogue(W, n); if (!was) n.rogueT = W.now; n.rogue = Math.max(n.rogue || 0, W.now + tq(W, ROGUE_MIN));
      if (!was) {
        news(W, u, `☠ ${n.name} has been declared a rogue state. The world has imposed a full embargo.`);
        log(n, `Your nation has been declared a rogue state: ${NOADM ? 'trade agreements cancelled, worse market prices' : 'full trade embargo, trade agreements cancelled'}, allies have walked away, and the world may attack you freely. It lasts at least ${ROGUE_MIN / HOUR} hours and ends only when your aggression falls below 50.`, W);
        note(W, u, 'war', '☠ Your nation is now a rogue state under full international embargo.');
        for (const a of allies(W, u)) { setRel(W.A[a], u, 'unally', W.now); note(W, a, 'diplo', `You ended your alliance with ${n.name}, which has been declared a rogue state.`); touch(W, a); }
        for (const v of others(W, u)) if (!W.A[v].ai) note(W, v, 'war', `☠ ${n.name} has been declared a rogue state. Attacking it adds no aggression, and you fight it at +15% strength.`);
      }
      return !was;
    }
    // rogue states from before this change (24 hours) also end after 12 hours once aggression is below 50
    if (n.rogue && !n.nukeRogue && W.now < n.rogue && (n.aggr || 0) < 50 && W.now >= (n.rogueT || n.rogue - 24 * HOUR) + ROGUE_MIN) n.rogue = W.now; // never for a nuclear strike: that rogue status runs its full time
    if (n.rogue && W.now >= n.rogue) {
      if ((n.aggr || 0) < 50) { n.rogue = 0; delete n.nukeRogue; news(W, u, `International sanctions on ${n.name} have been lifted.`); note(W, u, 'war', 'The world has lifted its embargo. Your nation is no longer a rogue state.'); }
      else n.rogue = W.now + tq(W, 3 * HOUR); // still too aggressive: the embargo continues
      return true;
    }
    return false;
  }
  function tick(W, u, active, rng) {
    if (W.A[u] && (W.A[u].wgz || 0) > W.now) return false; // frozen for war games: nothing happens to the real nation
    const n = W.A[u]; let changed = false; finSync(W, n); if (pxRefresh(W, u)) changed = true;
    const k = Math.floor((W.now - n.lastTick) / TICK);
    if (k > 0) { if (active) for (let i = 0; i < Math.min(k, 12); i++) tickOnce(W, u, rng); else if ((n.aggr || 0) > 0) n.aggr = Math.max(0, n.aggr - k * W.m.aggrDecay); /* aggression keeps cooling while the leader is offline */ n.lastTick += k * TICK; changed = true; }
    if ((n.lgq || []).length && n.lgq.some(q => q.t <= W.now)) { const due = n.lgq.filter(q => q.t <= W.now), back = due.reduce((t, q) => t + (q.n || 0), 0); n.lgq = n.lgq.filter(q => q.t > W.now); if (!n.lgq.length) delete n.lgq; if (back > 0) { n.troops = (n.troops || 0) + back; note(W, u, 'war', `🛠 Survivor: ${num(back)} troops who scattered in battle have made their way back to your army.`); } changed = true; }
    if (W.now - n.nextCard > 3 * HOUR) n.nextCard = W.now - 3 * HOUR;
    if (rogueCheck(W, u)) changed = true;
    if (n.nuke) { if (!n.iaeaAt) { n.iaeaAt = W.now + tq(W, INSPECT.everyH * HOUR); changed = true; } else if (W.now >= n.iaeaAt) { const fee = inspectFee(n), pay = Math.max(0, Math.min(fee, n.cash)); n.cash -= pay; if (fee > pay) n.debt = (n.debt || 0) + (fee - pay); n.iaeaAt = W.now + tq(W, INSPECT.everyH * HOUR); n.iaeaPaid = fee;
      log(n, `Mandatory international nuclear inspections: ${money(fee)} charged${fee > pay ? ` (${money(fee - pay)} added to your debt)` : ''}. Every nuclear nation pays this once a day.`, W); note(W, u, 'economy', `☢ Daily nuclear inspection fee: ${money(fee)}.`); changed = true; } } finSync(W, n, 'nuclear');
    if (expedResolve(W, u, rng)) changed = true; finSync(W, n, 'exped');
    if (n.gp && Object.keys(n.gp).length && grandResolve(W, u, rng)) changed = true;
    if (n.sdBack && sdTick(W, u)) changed = true;
    if (n.para && paraTick(W, u)) changed = true;
    if (n.pctr && talksTick(W, u)) changed = true;
    finSync(W, n, 'projects'); if (autoBuyTick(W, u)) changed = true; if (xcTick(W, u)) changed = true; if (convoyTick(W, u)) changed = true; if (landCapTick(W, u)) changed = true; finSync(W, n, 'market');
    if (n.up && upTick(W, u)) changed = true; finSync(W, n, 'develop');
    if (n.dome && n.empT && domeDecay(W, u, rng)) changed = true;
    if (n.dome && n.empT && n.empT <= W.now) { delete n.empT; delete n.empAt; delete n.empRoll; if (n.dome.ready <= W.now) note(W, u, 'economy', `🛡 Your Golden Dome is back online after the EMP strike.`); changed = true; }
    if (n.dome && n.dome.up && n.dome.up.ready <= W.now) { n.dome.lvl = n.dome.up.lvl; delete n.dome.up; note(W, u, 'economy', `🛡 Your Golden Dome is now level ${n.dome.lvl}: it covers everything within ${num(domeKm(n))} km of your capital, stops ${Math.round(domeMis(n) * 100)}% of missiles there and has a ${Math.round(domeNuke(n) * 100)}% chance against a nuclear missile.`); changed = true; }
    if (offersExpire(W, u)) changed = true;
    if (n.frozen && n.frozen.until <= W.now) { const a = n.frozen.amt || 0; n.cash += a; n.frozen = null; log(n, `The asset freeze has ended: ${money(a)} returned to your treasury.`, W); note(W, u, 'council', `The World Council asset freeze has ended. ${money(a)} is back in your treasury.`); changed = true; } finSync(W, n, 'council');
    if (k > 0) { mState(W, u); achCheck(W, u); }
    if (n.chain && W.now >= n.chain.at && n.cards.length < 4) { n.cards.push({ id: rid(), i: 'ch:' + n.chain.k }); delete n.chain; changed = true; }
    if (n.autoDec && !n.ai && n.cards && n.cards.length && advise(W, u, rng)) changed = true;
    if (k > 0 && n.conq) for (let i = 0; i < Math.min(k, 12); i++) if (rebels(W, u, rng)) changed = true;
    if (k > 0 && active) for (let i = 0; i < Math.min(k, 12); i++) if (neglect(W, u, rng)) changed = true;
    if (k > 0) for (let i = 0; i < Math.min(k, 12); i++) { finSync(W, n, 'auto'); if (overTick(W, u, rng)) changed = true; finSync(W, n, 'admin'); if (farLands(W, u, rng)) changed = true; if (tributeTick(W, u)) changed = true; if (active && rushTick(W, u, rng)) changed = true; } if (outpostTidy(W, u)) changed = true; if (k > 0) { finSync(W, n, 'auto'); if (comebackTick(W, u)) changed = true; finSync(W, n, 'rewards'); }
    if (!n.ai && n.stability < REBEL.st && hexesOf(W, u).length >= REBEL.minProv && W.now - (n.rebWarn || 0) > 12 * HOUR) { n.rebWarn = W.now; note(W, u, 'attack', `⚠ Unrest is spreading: with stability below ${REBEL.st}, outlying provinces may declare independence. Raise stability (Address the Nation, budget, laws) and keep troops in your provinces.`); changed = true; }
    while (W.now >= n.nextCard) { if (n.cards.length < 3 && active) addCard(W, u, rng); n.nextCard += 40 * MIN; changed = true; }
    if (n.gov === 'dem' && n.nextElection && W.now >= n.nextElection) { election(W, u, rng); changed = true; }
    for (const h of Object.keys(n.hexes)) if (owner(W, h) !== u) { delete n.hexes[h]; changed = true; }
    finSync(W, n, 'auto');
    if (changed) touch(W, u);
    return changed;
  }
  // a world event begins: every nation gets a response decision
  function startEvent(W, key) { const e = EVENTS[key]; if (!e) return; for (const u of Object.keys(W.A)) { const n = W.A[u]; n.cards = [{ id: rid(), i: 'ev:' + key }, ...n.cards.filter(c => c.i !== 'ev:' + key)].slice(0, 4); touch(W, u); } }


  // ================= national laws =================
  const lawSlots = n => Math.min(5, 1 + Math.floor(rankOf(n.xp) / 2));
  const lawCost = n => Math.max(1e5, Math.round(pxGdp(n) * .005));
  function setLaw(W, u, k, on) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!has(LAWS, k)) fail('Unknown law.'); n.laws = n.laws || [];
    if (left(W, n, 'law')) fail(`Parliament needs time before another change: ${fmtT(left(W, n, 'law'))}.`);
    if (on) {
      if (n.laws.includes(k)) fail('That law is already in force.');
      if (n.laws.length >= lawSlots(n)) fail(`Your rank allows ${lawSlots(n)} law${lawSlots(n) > 1 ? 's' : ''} at once. Repeal one first, or rank up.`);
      const c = lawCost(n); if (n.cash < c) fail(`Passing a law costs ${money(c)}.`);
      n.cash -= c; n.laws.push(k); log(n, `Passed a new law: ${LAWS[k].n}.`, W); news(W, u, `${n.name} has passed a new law: ${LAWS[k].n}.`);
    } else { if (!n.laws.includes(k)) fail('That law is not in force.'); n.laws = n.laws.filter(x => x !== k); log(n, `Repealed: ${LAWS[k].n}.`, W); }
    n.cd.law = W.now + tq(W, 6 * HOUR); touch(W, u); achCheck(W, u);
    return { msg: on ? `${LAWS[k].n} is now law.` : `${LAWS[k].n} repealed.` };
  }

  // ================= megaprojects =================
  const wonderHolder = (W, k) => Object.keys(W.A).find(v => W.A[v].wonders && W.A[v].wonders[k]) || null;
  const STAGE_H = 8, WONDER_MAX = 3; // a nation can own at most 3 megaprojects, so others get a chance (wonders taken by conquering a capital still count, and are kept)
  const wonderCount = n => Object.keys((n && n.wonders) || {}).filter(k => has(WONDERS, k)).length;
  function wonder(W, u, k, abandon) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!has(WONDERS, k)) fail('Unknown project.'); const Wd = WONDERS[k];
    if (abandon) { if (!n.proj || n.proj.k !== k) fail('You are not building that.'); n.proj = null; log(n, `Abandoned the ${Wd.n}.`, W); touch(W, u); return { msg: `${Wd.n} abandoned.` }; }
    if (rankOf(n.xp) < 2) fail('Megaprojects need the rank of Mayor.');
    const h = wonderHolder(W, k); if (h) fail(h === u ? 'You already own this wonder.' : `${W.A[h].name} already owns the ${Wd.n}.`);
    if (n.proj && n.proj.k !== k) fail(`You are already building the ${WONDERS[n.proj.k].n}. One megaproject at a time.`);
    if (wonderCount(n) >= WONDER_MAX) fail(`You already own ${wonderCount(n)} megaprojects, the most one nation can have (${WONDER_MAX}). Leave the rest for other nations.`);
    if (n.proj && n.proj.next > W.now) fail(`Workers are still building stage ${n.proj.stage}: next stage in ${fmtT(n.proj.next - W.now)}.`);
    const c = Wd.cost; for (const r in c) if ((r === 'cash' ? n.cash : n.res[r] || 0) < c[r]) fail(`Each stage needs ${money(c.cash)}${Object.keys(c).filter(r => r !== 'cash').map(r => `, ${num(c[r])} ${r}`).join('')}.`);
    for (const r in c) { if (r === 'cash') n.cash -= c[r]; else n.res[r] -= c[r]; }
    const first = !n.proj; n.proj = n.proj || { k, stage: 0, spent: 0, t: W.now }; n.proj.stage++; n.proj.spent += c.cash; n.proj.next = W.now + tq(W, STAGE_H * HOUR);
    if (first) { news(W, u, `${n.name} has begun building the ${Wd.n}.`); for (const v of Object.keys(W.A)) if (v !== u && W.A[v].proj && W.A[v].proj.k === k) note(W, v, 'economy', `${n.name} is racing you to build the ${Wd.n}!`); }
    if (n.proj.stage >= Wd.stages) {
      n.wonders = { ...(n.wonders || {}), [k]: W.now }; n.proj = null; gainXP(W, u, 150 * softX(Wd.fx));
      news(W, u, `🏛 ${n.name} has completed the ${Wd.n} — a wonder of the world!`); (W.cine = W.cine || []).push({ k: 'wonder', a: n.name, x: Wd.n, h: n.cap }); log(n, `The ${Wd.n} is complete: ${Wd.d}`, W);
      for (const v of Object.keys(W.A)) { const o = W.A[v]; if (v !== u && o.proj && o.proj.k === k) { const back = Math.round(o.proj.spent * .5); o.cash += back; o.proj = null; note(W, v, 'economy', `${n.name} finished the ${Wd.n} first. Half of what you spent (${money(back)}) was refunded.`); log(o, `Lost the race for the ${Wd.n}; ${money(back)} refunded.`, W); touch(W, v); } }
      for (const v of Object.keys(W.A)) if (v !== u && !W.A[v].ai) note(W, v, 'event', `🏛 ${n.name} completed the ${Wd.n}.`);
      achCheck(W, u); touch(W, u); return { msg: `🏛 The ${Wd.n} is complete!` };
    }
    log(n, `${Wd.n}: stage ${n.proj.stage} of ${Wd.stages} complete.`, W); gainXP(W, u, 20 * softX(Wd.fx)); touch(W, u);
    return { msg: `${Wd.n}: stage ${n.proj.stage} of ${Wd.stages} done. Next stage in ${STAGE_H} hours.` };
  }

  // ================= expeditions =================
  const expUnit = n => Math.max(EXP.min, (n.gdp || 0) * EXP.unit);
  const expLvl = (n, k) => Math.min(EXP.maxLvl, Math.floor(Math.log2(((n.expd || {})[k] || 0) + 1)));
  const expArts = n => Object.keys(n.arts || {}).length;
  // ----- Dec 7: Explorers' Guild, daily contracts and joint expeditions -----
  const epOf = n => n && n.exEP != null ? n.exEP : Math.round((((n && n.tally) || {}).exped || 0) * 12 + (((n && n.tally) || {}).exLeg || 0) * 40);
  const guildOf = n => { const e = epOf(n); let r = 0; EXGUILD.ranks.forEach((q, i) => { if (e >= q[1]) r = i; }); return r; };
  const guildF = n => EXGUILD.haul * guildOf(n);
  let EXACT = null; // the nation actually giving orders on a joint trip
  function epAdd(W, u, v) { const n = W.A[u]; if (!n || !(v > 0)) return; const r0 = guildOf(n); n.exEP = epOf(n) + Math.round(v); const r1 = guildOf(n);
    if (r1 > r0) { const open = Object.values(EXPEDS).filter(E => E.guild === r1).map(E => E.n); const t = `🧭 Explorers' Guild: you are now a ${EXGUILD.ranks[r1][0]}! +${r1}% on every expedition haul${open.length ? `, and the ${open.join(' and ')} ${open.length > 1 ? 'are' : 'is'} now open to you` : ''}.`; note(W, u, 'economy', t); log(n, t, W); } }
  const ctDay = W => Math.floor(W.now / (24 * HOUR));
  function ctList(W, u) { const n = W.A[u]; if (!n) return null; const d = ctDay(W); if (n.exct && n.exct.d === d && Array.isArray(n.exct.l)) return n.exct;
    let h = 7; for (const ch of String(u) + ':' + d) h = (h * 31 + ch.charCodeAt(0)) >>> 0; const R = () => { h = (Math.imul(h, 1103515245) + 12345) >>> 0; return h / 4294967296; };
    const dests = Object.keys(EXPEDS).filter(k => !EXPEDS[k].guild && EXPEDS[k].cx <= 8 && (!EXPEDS[k].coast || hasCoast(W, u))), kinds = Object.keys(EXCT).filter(k => k !== 'go'), pick = ['go'];
    while (pick.length < 3) { const k = kinds[Math.floor(R() * kinds.length)]; if (!pick.includes(k)) pick.push(k); }
    n.exct = { d, l: pick.map(k => { const c = { k, p: 0 }; if (k === 'go') c.dst = dests[Math.floor(R() * dests.length)] || 'caves'; return c; }) }; return n.exct; }
  const ctName = c => EXCT[c.k] ? EXCT[c.k].n(c.dst && EXPEDS[c.dst] ? EXPEDS[c.dst].n.toLowerCase() : '') : '';
  const ctPay = n => Math.round(expUnit(n) * 3);
  function ctBump(W, u, k, v, dst) { const n = W.A[u]; if (!n || !EXCT[k]) return; const L = ctList(W, u); for (const c of L.l) if (c.k === k && !c.done && (!c.dst || c.dst === dst)) { c.p = Math.min(EXCT[k].g, (c.p || 0) + (v || 1)); if (c.p >= EXCT[k].g) { c.done = 1; note(W, u, 'economy', `📜 Expedition contract done: ${ctName(c)}. Claim your reward on the Expeditions page.`); } } }
  function ctClaim(W, u, i) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const L = ctList(W, u), c = L.l[Math.floor(Number(i))]; if (!c) fail('Unknown contract.'); if (!c.done) fail('That contract is not finished yet.'); if (c.cl) fail('You have already claimed that reward.');
    c.cl = 1; const cash = ctPay(n); n.cash += cash; epAdd(W, u, EXCT[c.k].ep); gainXP(W, u, 20); let bonus = '';
    if (L.l.every(z => z.cl) && !L.b) { L.b = 1; n.cash += cash; epAdd(W, u, 60); bonus = ` All three done today: a bonus of ${money(cash)} and 60 guild points!`; }
    touch(W, u); return { msg: `Contract reward: ${money(cash)}, ${EXCT[c.k].ep} guild points and 20 XP.${bonus}` }; }
  const jtN = x => x ? (x.with ? (x.pn || 1) : x.jt ? (x.jt.on || []).length : 0) : 0;
  const hasRole = (x, r) => !!(x && x.trek && jtN(x) && Object.values(x.trek.roles || {}).includes(r));
  const freeRole = x => Object.keys(EXJROLE).find(r => !Object.values((x.trek && x.trek.roles) || {}).includes(r)) || null;
  function setRole(W, u, x, who, r) { x.trek.roles = x.trek.roles || {}; if (x.trek.roles[who]) return; if (!has(EXJROLE, r) || Object.values(x.trek.roles).includes(r)) r = freeRole(x); if (r) x.trek.roles[who] = r; scoutPre(W, u, x); }
  function scoutPre(W, u, x, rng) { const T = x.trek; if (!T || !jtN(x) || !Object.values(T.roles || {}).includes('scout') || T.pre || T.st.length >= T.f.length) return; T.pre = { i: T.st.length, s: trekScene(W, u, x, T.st.length, rng || Math.random) }; }
  const nightOf = (W, tzo) => { const z = Number(tzo); if (!Number.isFinite(z) || Math.abs(z) > 840) return false; const h = Math.floor((((W.now - z * MIN) / HOUR) % 24 + 24) % 24); return h >= EXNIGHT.from || h < EXNIGHT.to; };
  function wexAdd(W, u, v) { const X = W.WEX; if (!X || X.done || !(v > 0) || W.now >= X.end || W.cfg.wex === false) return; X.prog = (X.prog || 0) + v; X.by = X.by || {}; X.by[u] = (X.by[u] || 0) + v; W.wexch = true; }
  function wexPay(W) { const X = W.WEX; if (!X) return 0; let k = 0; const L = WEXLIST.find(q => q.k === X.k) || { ic: '🌍', n: 'World expedition' };
    for (const [u, v] of Object.entries(X.by || {})) { const n = W.A[u]; if (!n || !(v > 0)) continue; const cash = Math.round(expUnit(n) * WEX.pay); n.cash += cash; gainXP(W, u, WEX.xp); epAdd(W, u, 50); k++;
      n.badges = [...(n.badges || []).filter(b => b.s !== 'wex' || b.k !== 'wex' + X.start), { s: 'wex', k: 'wex' + X.start, ic: L.ic, t: `World expedition · ${L.n}` }].filter((b, i, a) => b.s !== 'wex' || a.filter(z => z.s === 'wex').indexOf(b) >= a.filter(z => z.s === 'wex').length - 3);
      note(W, u, 'economy', `${L.ic} The world expedition "${L.n}" is complete! You helped with ${num(v)} points: ${money(cash)}, ${WEX.xp} XP, 50 guild points and a badge.`); log(n, `World expedition "${L.n}" complete: ${money(cash)} and a badge.`, W); touch(W, u); }
    return k; }
  const jtLinked = (W, u, v) => allies(W, u).includes(v) || sameBloc(W, u, v);
  const seedR = s0 => { let h = (s0 >>> 0) || 1; return () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; }; };
  function jtSync(W, u, x) { x = x || (W.A[u] && W.A[u].exped); if (!x || !x.jt) return; for (const v of x.jt.on || []) { const y = W.A[v] && W.A[v].exped; if (!y || y.with !== u || y.t !== x.t) continue;
      const was = y.back; y.trek = JSON.parse(JSON.stringify(x.trek)); y.pn = x.jt.on.length; y.party = [u, ...x.jt.on]; if (x.back != null && was == null) { y.back = trekBack(W, y); y.backAt = x.backAt; y.end = W.now; } touch(W, v); } }
  function jtInvite(W, u, v, x) { const n = W.A[u], m = W.A[v]; x = x || (n && n.exped); if (!x || x.with) fail('Only the nation that launched the expedition can invite partners.'); if (!x.trek) fail('This expedition cannot take partners.');
    if (!m || m.ai || v === u) fail('Unknown nation.'); if (!jtLinked(W, u, v)) fail(`${m.name} must be your ally or in your alliance.`); if (m.exped) fail(`${m.name} already has a team out on an expedition.`); if (rankOf(m.xp) < 1) fail(`${m.name} needs the rank of Elder for expeditions.`); x.jt = x.jt || { inv: {}, on: [] }; x.jt.inv = x.jt.inv || {};
    if (x.jt.on.includes(v) || x.jt.inv[v] > W.now) fail(`${m.name} is already invited.`); if (x.trek.st.length >= x.trek.f.length) fail('The team has passed its last stop: it is too late to join.');
    if (x.jt.on.length + Object.keys(x.jt.inv).filter(q => x.jt.inv[q] > W.now).length >= EXJT.max) fail(`At most ${EXJT.max} partner nations can join one expedition.`);
    x.jt.inv[v] = W.now + EXJT.inviteMin * MIN; m.exinv = [...(m.exinv || []).filter(i => i.u !== u && i.until > W.now), { u, k: x.k, risk: x.risk, t: x.t, until: x.jt.inv[v] }];
    note(W, v, 'economy', `🤝 ${n.name} invites you on a joint expedition: ${EXPEDS[x.k].n}. Join from the Expeditions page within ${EXJT.inviteMin} minutes. Every nation on a joint trip brings home more.`); touch(W, v); touch(W, u);
    return { msg: `Invitation sent to ${m.name}. They have ${EXJT.inviteMin} minutes to join, and must join before the first stop.` }; }
  function jtJoin(W, v, u, rng, role) { const n = W.A[v]; if (!n) fail('Found a nation first.'); let inv = (n.exinv || []).find(i => i.u === u && i.until > W.now); const L0 = W.A[u], x0 = L0 && L0.exped;
    if (!inv && x0 && x0.jt && x0.jt.open && !x0.with && sameBloc(W, u, v) && v !== u) { if ((x0.jt.on || []).length + Object.keys(x0.jt.inv || {}).filter(q => x0.jt.inv[q] > W.now && q !== v).length >= EXJT.max) fail('That expedition is full.'); x0.jt.inv = { ...(x0.jt.inv || {}), [v]: W.now + MIN }; inv = { u, t: x0.t }; }
    if (!inv) fail('That invitation has expired.');
    const L = W.A[u], x = L && L.exped; if (!x || x.t !== inv.t || !x.jt || !(x.jt.inv || {})[v]) { n.exinv = (n.exinv || []).filter(i => i.u !== u); fail('That expedition has already left without you.'); }
    if (x.trek.st.length >= x.trek.f.length) fail('Too late: the team has passed its last stop.'); if (rankOf(n.xp) < 1) fail('Expeditions need the rank of Elder.'); if (n.exped) fail('You already have an expedition out.');
    const late = x.trek.st.length, lf = 1 - EXLATE * late, c = Object.fromEntries(Object.entries(expedCost(W, v, x.k)).map(([r, q]) => [r, Math.round(q * lf)])); for (const r in c) if ((r === 'cash' ? n.cash : n.res[r] || 0) < c[r]) fail(`Your share of this expedition costs ${money(c.cash)}${Object.keys(c).filter(r => r !== 'cash').map(r => `, ${num(c[r])} ${r}`).join('')}.`);
    for (const r in c) { if (r === 'cash') n.cash -= c[r]; else n.res[r] -= c[r]; }
    const cr = crewGet(n, rng || Math.random, W.now), fit = cr.filter(q => !q.h); for (const q of cr) if (q.h) q.h = 0;
    n.exped = { k: x.k, risk: x.risk, c: c.cash, t: x.t, end: x.end, with: u, pn: 1, trek: JSON.parse(JSON.stringify(x.trek)), crew: (fit.length >= 2 ? fit : cr).slice(0, 3).map(q => q.n) }; if (late) n.exped.late = late; if (x.night) n.exped.night = 1;
    delete x.jt.inv[v]; x.jt.on.push(v); setRole(W, u, x, v, role); n.exinv = (n.exinv || []).filter(i => i.u !== u); jtSync(W, u, x);
    const E = EXPEDS[x.k]; note(W, u, 'economy', `🤝 ${n.name} has joined your ${E.n.toLowerCase()}. Everyone on the trip now brings home ${Math.round(EXJT.m * x.jt.on.length * 100)}% more.`);
    log(n, `You joined ${L.name}'s ${E.n.toLowerCase()} as a partner.`, W); touch(W, u); touch(W, v); mTrack(W, v, 'exped', 1);
    return { msg: `You have joined ${L.name}'s ${E.n.toLowerCase()}${late ? ` after ${late} stop${late > 1 ? 's' : ''}, for a ${Math.round(EXLATE * late * 100)}% smaller share` : ''}. You are the ${(EXJROLE[x.trek.roles[v]] || { n: 'crew' }).n.toLowerCase()}. You vote together at every stop.` }; }
  function jtNo(W, v, u) { const n = W.A[v]; if (!n) fail('Found a nation first.'); n.exinv = (n.exinv || []).filter(i => i.u !== u); const x = W.A[u] && W.A[u].exped; if (x && x.jt && x.jt.inv) { delete x.jt.inv[v]; note(W, u, 'economy', `${n.name} cannot join your expedition this time.`); touch(W, u); } touch(W, v); return { msg: 'Invitation declined.' }; }
  function jtTally(W, u, x, st, rng) { const vo = st.vo || {}, ids = Object.keys(vo); if (!ids.length || st.pick) return false; let b = 0, sf = 0; for (const q of ids) { const w_ = q === u && st.lc ? 2 : 1; vo[q].v === 'bold' ? b += w_ : sf += w_; }
    const win = b > sf ? 'bold' : sf > b ? 'safe' : ((vo[u] || {}).v || 'safe'), src = (vo[u] && vo[u].v === win ? vo[u] : ids.map(q => vo[q]).find(z => z.v === win)) || {}, li = x.trek.st.length;
    if (src.nx != null && li < 3 && x.trek.w[li] !== src.nx) x.trek.w[li] = src.nx;
    const all = [u, ...((x.jt && x.jt.on) || [])], agree = all.every(q => vo[q] && vo[q].v === win);
    trekOrder(W, u, x, st, win, rng || Math.random); if (agree) { st.agree = 1; trekMo(x, 1); st.mo = x.trek.mo || 0; }
    const lab = win === 'bold' ? st.a : st.b, msg = `🗳 The party voted ${b}–${sf} at ${st.at}: "${lab}". ${st.out}${agree ? ' Everyone agreed: teamwork bonus!' : ''}`;
    for (const q of all) { const m = W.A[q]; if (m) { log(m, msg, W); if (q !== (EXACT || '')) note(W, q, 'economy', msg); } } jtSync(W, u, x); return true; }
  function jtEmote(W, u, e) { const y = W.A[u] && W.A[u].exped; if (!y) fail('No expedition is under way.'); const lead = y.with || u, x = y.with ? W.A[y.with] && W.A[y.with].exped : y; if (!x || !x.trek || !(x.jt && x.jt.on && x.jt.on.length)) fail('Emotes are for joint expeditions.');
    if (!EXJT.emo.includes(e)) fail('Unknown emote.'); x.trek.emt = x.trek.emt || {}; if (W.now - (x.trek.emt[u] || 0) < EXJT.emoS * 1000) fail('Not so fast.'); x.trek.emt[u] = W.now;
    x.trek.em = [...(x.trek.em || []), { u, e, t: W.now }].slice(-12); touch(W, lead); jtSync(W, lead, x); return { msg: '', em: e }; }
  function jtRoleCmd(W, u, r) { const y = W.A[u] && W.A[u].exped; if (!y || !y.trek) fail('No expedition is under way.'); const lead = y.with || u, x = y.with ? W.A[lead] && W.A[lead].exped : y; if (!x) fail('The trip is on its way home.');
    if ((x.trek.roles || {})[u]) fail('You already have a job on this trip.'); if (!has(EXJROLE, r)) fail('Unknown job.'); if (Object.values(x.trek.roles || {}).includes(r)) fail('Someone already has that job.');
    x.trek.roles = { ...(x.trek.roles || {}), [u]: r }; scoutPre(W, lead, x); touch(W, lead); jtSync(W, lead, x); return { msg: `You are the ${EXJROLE[r].n.toLowerCase()}: ${EXJROLE[r].d}` }; }
  function jtOpen(W, u) { const x = W.A[u] && W.A[u].exped; if (!x || !x.trek || x.with) fail('Only the leader of an expedition can do that.'); if (x.trek.st.length >= x.trek.f.length) fail('The team has passed its last stop.'); if (!blocOf(W, u)) fail('Join an alliance first.');
    x.jt = x.jt || { inv: {}, on: [] }; x.jt.open = x.jt.open ? 0 : 1; touch(W, u); return { msg: x.jt.open ? 'Your expedition is on the alliance board: anyone in your alliance can join.' : 'Your expedition is off the alliance board.' }; }
  function jtLastCall(W, u) { const x = W.A[u] && W.A[u].exped; if (!x || !x.trek || x.with) fail('Only the leader can make the last call.'); const st = x.trek.st[x.trek.st.length - 1]; if (!st || st.pick || !st.vo || !st.vo[u]) fail('Vote first, then you can make the last call.');
    const left = st.vt + EXJT.voteMin * MIN - W.now; if (left > 30e3) fail('The last call opens in the final 30 seconds of the vote.'); if (st.lc) fail('You have already made the last call.'); st.lc = 1; touch(W, u); jtSync(W, u, x);
    for (const q of x.jt.on || []) note(W, q, 'economy', `📣 Last call! ${W.A[u].name} doubled their vote at ${st.at}.`); return { msg: 'Last call: your vote counts double.' }; }
  function jtChat(W, u, t) { const y = W.A[u] && W.A[u].exped; if (!y) fail('No expedition is under way.'); const lead = y.with || u, x = y.with ? W.A[y.with] && W.A[y.with].exped : y; if (!x || !x.trek || !(x.jt && x.jt.on && x.jt.on.length)) fail('Party chat is for joint expeditions.');
    t = String(t || '').trim().slice(0, 200); if (!t) fail('Type a message first.'); x.trek.cht = x.trek.cht || {}; if (W.now - (x.trek.cht[u] || 0) < 1500) fail('Not so fast.'); x.trek.cht[u] = W.now;
    x.trek.ch = [...(x.trek.ch || []), { u, t: W.now, x: t }].slice(-40); touch(W, lead); jtSync(W, lead, x); return { msg: '' }; }
  const jtRoute = (W, u, f) => { const y = W.A[u] && W.A[u].exped; if (!y || !y.with) return null; const L = W.A[y.with], x = L && L.exped; if (!x || x.t !== y.t) fail('The joint expedition is already on its way home.');
    EXACT = u; try { const r = f(y.with); jtSync(W, y.with, x); return r; } finally { EXACT = null; } };
  function expedCost(W, u, k) { const n = W.A[u], E = EXPEDS[k]; return { ...E.cost, cash: Math.round(Math.max(E.cost.cash, expUnit(n) * E.cx)) }; }
  function expedOdds(W, u, k, risk, push) { // chances shown to the player before launch
    const n = W.A[u], R = EXRISK[risk] || EXRISK.standard, L = expLvl(n, k), d = Math.min(.6, (R.d + (push ? EXP.push.d : 0)) * (1 - EXP.lvlD * L));
    return { lose: d, empty: R.e, win: 1 - d - R.e, mult: R.m * (1 + EXP.lvlM * L) * (1 + EXP.artM * expArts(n)) * (1 + guildF(n)) * (push ? EXP.push.m : 1), leg: R.leg * (EXP.leg + EXP.legLvl * L), lvl: L };
  }
  // ================= expeditions =================
  function expedition(W, u, k, risk, rng, opt) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!has(EXPEDS, k)) fail('Unknown destination.'); const E = EXPEDS[k];
    risk = has(EXRISK, risk) ? risk : 'standard';
    if (rankOf(n.xp) < 1) fail('Expeditions need the rank of Elder.'); if (n.exped) fail(`Your expedition returns in ${fmtT(n.exped.end - W.now)}.`);
    if (E.coast && !hasCoast(W, u)) fail(`The ${E.n.toLowerCase()} needs a coastal province.`);
    if (E.guild && guildOf(n) < E.guild) fail(`The ${E.n.toLowerCase()} needs Explorers' Guild rank ${E.guild} (${EXGUILD.ranks[E.guild][0]}).`);
    const c = expedCost(W, u, k); for (const r in c) if ((r === 'cash' ? n.cash : n.res[r] || 0) < c[r]) fail(`This expedition needs ${money(c.cash)}${Object.keys(c).filter(r => r !== 'cash').map(r => `, ${num(c[r])} ${r}`).join('')}.`);
    for (const r in c) { if (r === 'cash') n.cash -= c[r]; else n.res[r] -= c[r]; }
    n.exped = { k, risk, c: c.cash, t: W.now, end: W.now + tq(W, E.h * HOUR), trek: trekNew(rng) };
    { const o = opt || {}, x = n.exped, R = rng || Math.random; if (has(EXLEAD, o.lead)) x.lead = o.lead; const g = [...new Set((Array.isArray(o.gear) ? o.gear : []).map(String).filter(q => has(EXGEAR, q)))].slice(0, EXGEARN); if (g.length) x.gear = g;
      if (o.v2) { /* only a page that knows about rivals and crews gets them */ if (R() < EXRIVAL.p) x.trek.rv = { n: EXRIVALS[Math.floor(R() * EXRIVALS.length)], pick: null }; const cr = crewGet(n, R, W.now), fit = cr.filter(m => !m.h); for (const m of cr) if (m.h) m.h = 0; /* the hurt sit this one out and are fit again next time */ x.crew = (fit.length >= 2 ? fit : cr).slice(0, 3).map(m => m.n); }
      if (has(EXJROLE, o.role)) { x.trek.roles = { [u]: o.role }; } if (o.open) x.jt = { inv: {}, on: [], open: 1 }; if (nightOf(W, o.tzo)) x.night = 1;
      if (Array.isArray(o.inv)) for (const v of [...new Set(o.inv.map(String))].slice(0, EXJT.max)) { try { jtInvite(W, u, v, x); (x.invOk = x.invOk || []).push(v); } catch (e) { (x.invNo = x.invNo || []).push(e.message); } } } log(n, `An expedition has set out: ${E.n} (${EXRISK[risk].n.toLowerCase()}). It returns in ${E.h} hours.`, W); touch(W, u); mTrack(W, u, 'exped', 1);
    const x_ = n.exped, inv_ = x_.invOk ? ` Invitations sent to ${x_.invOk.map(v => W.A[v].name).join(' and ')}.` : '', no_ = x_.invNo ? ` Not invited: ${x_.invNo.join(' ')}` : ''; delete x_.invOk; delete x_.invNo;
    return { msg: `Expedition launched — back in ${E.h} hours.${inv_}${no_}` };
  }
  // ----- the trek: a route across the expedition's map with three stops, each with a situation and orders to give -----
  const trekNew = rng => { const R = rng || Math.random; return { seed: Math.floor(R() * 1e9), w: [0, 1, 2].map(() => Math.floor(R() * 3)), f: TREK.f.map(f => Math.round((f + (R() * 2 - 1) * TREK.jit) * 1000) / 1000), st: [], mo: 0 }; };
  const crewGet = (n, R, now) => { const have = Array.isArray(n.excrew) ? n.excrew.map(m => ({ ...m })) : []; while (have.length < EXCREWN) { const free = EXCREW.filter(q => !have.some(m => m.n === q)); have.push({ n: free[Math.floor(R() * free.length)] || 'Recruit', r: Math.floor(R() * EXROLES.length), t: 0, s: now }); } n.excrew = have; return have; };
  const crewBonus = n => { const c = Array.isArray(n && n.excrew) ? n.excrew : []; return c.length ? Math.min(.03, .005 * c.reduce((t, m) => t + (m.t || 0), 0) / c.length) : 0; }; // a seasoned crew gambles a little better: half a point per average trip, up to 3 points
  const trekP = (x, n) => { const T = x.trek || {}, st = T.st && T.st[T.st.length - 1], sk = st && !st.pick ? st.sk || 0 : 0; return clamp(TREK.p + TREK.mo.p * Math.max(0, T.mo || 0) + legendF(n, 'expl') + ((EXLEAD[x.lead] || {}).p || 0) + crewBonus(n) + sk, .3, .9); }; // a confident crew gambles better, but a shaken one never drops below the base odds, so one bad stop does not snowball // the odds of a gamble paying off, with the crew's morale
  const trekMo = (x, d) => { const T = x.trek; T.mo = clamp((T.mo || 0) + d, -TREK.mo.max, TREK.mo.max); };
  const trekKind = (x, i) => { const M = EXMAP[x.k], w = x.trek && x.trek.w, p = M && w && M.c[i] && M.c[i][w[i]]; return (p && p[3]) || 'n'; };
  // every situation this expedition can meet: its own, the ones any expedition can meet, and the admins' additions
  function trekDb(W, k) { const out = []; const add = (id, e) => { if (Array.isArray(e) && e.length >= 7 && e.slice(1, 7).every(t => typeof t === 'string' && t)) out.push({ id, ic: String(e[0] || '🧭').slice(0, 8), q: e[1], a: e[2], b: e[3], g: e[4], x: e[5], s: e[6], c: Array.isArray(e[7]) && e[7][0] && e[7][1] ? e[7] : null }); };
    (EXSCN[k] || []).forEach((e, i) => add(k.slice(0, 2) + i, e)); if (!EXOWN[k]) EXSCN.any.forEach((e, i) => add('an' + i, e));
    for (const c of (W.cfg && Array.isArray(W.cfg.exScn) ? W.cfg.exScn : [])) if (c && (c.k === k || (c.k === 'any' && !EXOWN[k])) && c.id) add('cu' + c.id, [c.ic, c.q, c.a, c.b, c.g, c.x, c.s]);
    return out; }
  const trekPlace = (x, i) => { const M = EXMAP[x.k], w = x.trek && x.trek.w; return M && w && M.c[i] && M.c[i][w[i]] ? M.c[i][w[i]][2] : 'the trail'; };
  function trekScene(W, u, x, i, rng) { if (rng() < .05) { const j = Math.floor(rng() * EXRARE.length), e = EXRARE[j], cr = (x.crew && x.crew[0]) || EXCREW[Math.floor(rng() * EXCREW.length)], nn = 2 + Math.floor(rng() * 4), fl = t => String(t).replace(/\{c\}/g, cr).replace(/\{n\}/g, nn); return { id: 'rr' + j, ic: e[0], at: trekPlace(x, i), in: '', q: fl(e[1]), a: fl(e[2]), b: fl(e[3]), c: null, cr, nn, t: W.now, pick: null, rare: 1 }; }
    const n = W.A[u], db = trekDb(W, x.k), seen = n.exsn || [], used = new Set(x.trek.st.map(s => s.id)); let pool = db.filter(s => !seen.includes(s.id) && !used.has(s.id)); if (!pool.length) pool = db.filter(s => !used.has(s.id)); if (!pool.length) pool = db;
    const S = pool[Math.floor(rng() * pool.length)], crew = EXCREW[Math.floor(rng() * EXCREW.length)], num_ = 2 + Math.floor(rng() * 4), intro = (EXINTRO[x.k] || [''])[Math.floor(rng() * (EXINTRO[x.k] || ['']).length)], fill = t => String(t).replace(/\{c\}/g, crew).replace(/\{n\}/g, num_);
    n.exsn = [...seen, S.id].slice(-TREK.seen);
    let hsh = 0; for (const ch of S.id + x.trek.seed) hsh = (hsh * 31 + String(ch).charCodeAt(0)) >>> 0; const cr2 = x.crew && x.crew.length ? x.crew[Math.floor(rng() * x.crew.length)] : null;
    const out = { id: S.id, ic: S.ic, at: trekPlace(x, i), in: intro, q: fill(S.q), a: fill(S.a), b: fill(S.b), c: S.c ? fill(S.c[0]) : null, cr: crew, nn: num_, t: W.now, pick: null }; if (x.gear) out.gr = EXGEARK[hsh % EXGEARK.length]; /* the piece of kit that would solve this one */ if (cr2) { out.cr = cr2; out.q = String(S.q).replace(/\{c\}/g, cr2).replace(/\{n\}/g, num_); out.a = String(S.a).replace(/\{c\}/g, cr2).replace(/\{n\}/g, num_); out.b = String(S.b).replace(/\{c\}/g, cr2).replace(/\{n\}/g, num_); } return out; }
  const trekFill = (st, t) => String(t).replace(/\{c\}/g, st.cr || 'the surveyor').replace(/\{n\}/g, st.nn || 3);
  function trekOrder(W, u, x, st, v, rng) { const S = (st.rare && EXRARE[+String(st.id).slice(2)] ? { g: EXRARE[+String(st.id).slice(2)][4], x: EXRARE[+String(st.id).slice(2)][5], s: EXRARE[+String(st.id).slice(2)][6] } : null) || trekDb(W, x.k).find(s => s.id === st.id) || { g: 'The gamble paid off.', x: 'It went badly.', s: 'They played it safe.', c: ['', 'The money was well spent.'] };
    st.p = trekP(x, W.A[u]);
    if (v === 'bold') { const good = rng() < st.p; st.pick = 'bold'; st.r = good ? 1 : -1; if (good) ctBump(W, EXACT || u, 'bold', 1); st.out = trekFill(st, good ? S.g : S.x); trekMo(x, good ? 1 : -1); if (!good && x.crew && x.crew.length && !hasRole(x, 'med')) st.hurt = x.crew[Math.floor(rng() * x.crew.length)]; }
    else if (v === 'gear') { st.pick = 'gear'; st.r = 0; st.out = EXGEAR[st.gr].out; x.trek.gu = [...(x.trek.gu || []), st.gr]; trekMo(x, 1); }
    else if (v === 'spend') { st.pick = 'spend'; st.r = 0; st.out = trekFill(st, (S.c && S.c[1]) || 'The money was well spent.'); trekMo(x, 1); }
    else { st.pick = 'safe'; st.r = 0; st.out = trekFill(st, S.s); } st.mo = x.trek.mo || 0; }
  // what the orders so far have done to this trip: haul multiplier, change in disaster chance, and how many bold orders were given
  const trekMods = x => { let m = 1, d = 0, bold = 0; ((x.trek && x.trek.st) || []).forEach((st, i) => { const R = TREK.rt[trekKind(x, i)] || TREK.rt.n; m *= R.m; d += R.d; }); for (const st of (x.trek && x.trek.st) || []) { if (st.pick === 'bold') { bold++; if (st.r > 0) m *= TREK.good; else d += TREK.bad; } else if (st.pick === 'spend') { m *= TREK.spend.m; d += TREK.spend.d; } else if (st.pick === 'gear') { m *= EXGEARFX.m; d += EXGEARFX.d; } else if (st.pick === 'safe') d += TREK.safeD; }
    for (const st of (x.trek && x.trek.st) || []) { if (st.agree) m *= 1 + EXJT.agree; if (st.rare && st.pick) m *= st.pick === 'bold' ? (st.r > 0 ? 1.5 : 1) : 1.15; }
    if (hasRole(x, 'qm')) m *= 1.05; if (x.night) m *= EXNIGHT.m;
    const L = EXLEAD[x.lead]; if (L) { m *= L.m || 1; d += L.dz || 0; } const rv = x.trek && x.trek.rv; if (rv && rv.pick === 'coop') { m *= EXRIVAL.coop.m; d += EXRIVAL.coop.d; } else if (rv && rv.pick === 'sab') { if (rv.r > 0) m *= EXRIVAL.sab.m; else d += EXRIVAL.sab.d; }
    return { m, d, bold }; };
  const trekSpend = x => Math.round((x.c || 0) * TREK.spend.cost);
  const trekBack = (W, x) => { const fr = clamp((W.now - x.t) / Math.max(1, x.end - x.t), 0, 1); let hurt = 1; for (const st of (x.trek && x.trek.st) || []) if (st.pick === 'bold' && st.r < 0) hurt *= TREK.back.bad; /* a gamble that backfired costs part of what they carry home, so gambling at every stop and then turning back is never free money */ return Math.round((x.c || 0) * (TREK.back.base + TREK.back.per * fr) * trekMods(x).m * hurt); };
  function expedPick(W, u, v, rng, nx) { // orders at a stop on the trek (or the halfway decision of an expedition sent before treks existed)
    { const r = jtRoute(W, u, L => expedPick(W, L, v, rng, nx)); if (r) { const y = W.A[u].exped; if (y && y.back != null) expedResolve(W, u, rng || Math.random); return r; } }
    const n0 = W.A[u], x0 = n0 && n0.exped;
    if (x0 && x0.trek) { const R = rng || Math.random, E = EXPEDS[x0.k]; if (W.now >= x0.end) fail('Your expedition is already on its way home.');
      const st = x0.trek.st[x0.trek.st.length - 1], open = st && !st.pick;
      if (v === 'back') { if (!x0.trek.st.length) fail('The team has only just set out. They can turn back at their first stop.'); if (open) trekOrder(W, u, x0, st, 'safe', R); x0.back = trekBack(W, x0); x0.backAt = st ? st.at : ''; x0.end = W.now; if (x0.jt) jtSync(W, u, x0); expedResolve(W, u, R); touch(W, u); return { msg: 'The team has turned back and is home with what it found.' }; }
      if (!open) fail('There is no decision waiting.');
      if (v === 'spend') { if (!st.c) fail('That order is not available here.'); const py = W.A[EXACT || u] || n0, eng = hasRole(x0, 'eng') && !x0.trek.engU, c = eng ? 0 : trekSpend(py.exped || x0); if (eng) x0.trek.engU = 1; if (py.cash < c) fail(`That order costs ${money(c)}.`); py.cash -= c; }
      if (v === 'gear' && !(st.gr && (x0.gear || []).includes(st.gr) && !(x0.trek.gu || []).includes(st.gr))) fail('The team did not pack what this needs.');
      const li = x0.trek.st.length; let rtMsg = ''; // li = the leg the team starts next (1 or 2); the goal is fixed
      if (nx != null && nx !== '' && li < 3) { const j = Math.floor(Number(nx)); if (!(j >= 0 && j <= 2)) fail('Unknown route.'); const fr = (W.now - x0.t) / Math.max(1, x0.end - x0.t), f0 = x0.trek.f[li - 1], f1 = x0.trek.f[li]; if (fr > f0 + (f1 - f0) * TREK.rtLate) fail('The team is already on its way to the next stop. The route can only be chosen early in a leg.'); if (x0.trek.w[li] !== j) { x0.trek.w[li] = j; rtMsg = ` Heading for ${trekPlace(x0, li)} next.`; } }
      if ((v === 'bold' || v === 'safe') && x0.jt && (x0.jt.on || []).length) { const who = EXACT || u, all = [u, ...x0.jt.on]; st.vo = st.vo || {}; st.vo[who] = { v, nx: nx != null && nx !== '' ? Math.floor(Number(nx)) : undefined, t: W.now }; if (!st.vt) st.vt = W.now;
        if (all.every(q => st.vo[q])) { jtTally(W, u, x0, st, R); touch(W, u); return { msg: st.out, trek: { r: st.r, pick: st.pick, mo: x0.trek.mo || 0, agree: st.agree || 0 }, voted: 1 }; }
        const wait = all.filter(q => !st.vo[q]).map(q => (W.A[q] || {}).name || 'a partner'), lab = v === 'bold' ? st.a : st.b, me_ = (W.A[who] || {}).name;
        for (const q of all) if (q !== who) note(W, q, 'economy', `🗳 ${me_} voted "${lab}" at ${st.at}. Cast your vote on the Expeditions page: the order goes in ${EXJT.voteMin} minutes.`); touch(W, u); jtSync(W, u, x0);
        return { msg: `Your vote is in: "${lab}". Waiting for ${wait.join(' and ')}. The order goes as soon as everyone votes, or in ${EXJT.voteMin} minutes.`, vote: 1 }; }
      trekOrder(W, u, x0, st, v === 'bold' || v === 'spend' || v === 'gear' ? v : 'safe', R); touch(W, u); log(n0, `Expedition orders at ${st.at}: ${st.pick === 'bold' ? st.a : st.pick === 'spend' ? st.c : st.pick === 'gear' ? 'Use the ' + EXGEAR[st.gr].n.toLowerCase() : st.b}. ${st.out}`, W);
      return { msg: st.out + rtMsg, trek: { r: st.r, pick: st.pick, mo: x0.trek.mo || 0 } }; }
    const n = W.A[u], x = n && n.exped; if (!x || !x.ev || x.ev.pick) fail('There is no decision waiting.'); if (W.now >= x.end) fail('Your expedition is already on its way home.');
    x.ev.pick = v === 'push' ? 'push' : 'safe'; const E = EXPEDS[x.k], e = E.ev[x.ev.i] || E.ev[0]; touch(W, u);
    log(n, `Expedition orders sent: ${x.ev.pick === 'push' ? e[1] : e[2]}.`, W); return { msg: x.ev.pick === 'push' ? `${e[1]}! Bigger rewards, bigger risk.` : `${e[2]}. Playing it safe.` };
  }
  // a quick test of skill before a gamble: the better the player does, the better the odds at this stop (once per stop)
  function expedSkill(W, u, s) { { const r = jtRoute(W, u, L => expedSkill(W, L, s)); if (r) return r; } const n = W.A[u], x = n && n.exped, st = x && x.trek && x.trek.st[x.trek.st.length - 1]; if (!st || st.pick) fail('There is no decision waiting.'); if (st.sk != null) fail('The team has already made its attempt here.'); if (W.now - st.t < 2000) fail('Too fast.');
    st.sk = Math.round(clamp(Number(s) || 0, 0, 1) * EXSKILL * 1000) / 1000; if (Number(s) >= .95) ctBump(W, EXACT || u, 'skill', 1); touch(W, u); return { msg: st.sk > 0 ? `Well done: the gamble here is ${Math.round(st.sk * 100)} point${Math.round(st.sk * 100) === 1 ? '' : 's'} more likely to pay off.` : 'No luck this time. The odds here are unchanged.', sk: st.sk }; }
  // a rival team on the same ground: work with them, cut them out, or leave them be
  function expedRival(W, u, v, rng) { { const r = jtRoute(W, u, L => expedRival(W, L, v, rng)); if (r) return r; } const n = W.A[u], x = n && n.exped, rv = x && x.trek && x.trek.rv; if (!rv || rv.pick) fail('There is no rival team to deal with.'); if (x.trek.st.length < 2) fail('You have not met them yet.'); if (W.now >= x.end) fail('Your expedition is already on its way home.');
    let msg; if (v === 'coop') { rv.pick = 'coop'; msg = `Your team and ${rv.n} pooled their maps. Safer going, and the find will be shared.`; } else if (v === 'sab') { const good = (rng || Math.random)() < EXRIVAL.sab.p; rv.pick = 'sab'; rv.r = good ? 1 : -1; trekMo(x, good ? 1 : -1); msg = good ? `A few moved trail markers sent ${rv.n} the wrong way. The prize is yours alone.` : `${rv.n} caught your people at it. Tempers are up and they are now racing you hard.`; } else { rv.pick = 'race'; msg = `Your team tipped their hats to ${rv.n} and kept walking.`; }
    rv.msg = msg; touch(W, u); log(n, `Expedition: ${msg}`, W); return { msg, rival: { pick: rv.pick, r: rv.r || 0 } }; }
  function expedResolve(W, u, rng) {
    const n = W.A[u], x = n.exped; if (!x) return false; const E = EXPEDS[x.k]; if (!E) { n.exped = null; return true; }
    if (x.with && W.now < x.end) return false; // a partner on a joint trip follows the leader's stops
    if (x.trek && W.now < x.end) { const T = x.trek, fr = (W.now - x.t) / Math.max(1, x.end - x.t); let ch = false;
      { const lv = T.st[T.st.length - 1]; if (lv && !lv.pick && lv.vt && W.now - lv.vt >= EXJT.voteMin * MIN && jtTally(W, u, x, lv, rng)) ch = true; }
      while (T.st.length < T.f.length && fr >= T.f[T.st.length]) { const last = T.st[T.st.length - 1]; if (last && !last.pick && last.vo && jtTally(W, u, x, last, rng)) { /* the votes so far decide */ } else if (last && !last.pick) { trekOrder(W, u, x, last, 'safe', rng); last.auto = 1; trekMo(x, -1); last.mo = x.trek.mo; } const st = T.pre && T.pre.i === T.st.length ? { ...T.pre.s, at: trekPlace(x, T.st.length), t: W.now } : trekScene(W, u, x, T.st.length, rng); delete T.pre; T.st.push(st); scoutPre(W, u, x, rng); ch = true;
        note(W, u, 'economy', `${st.rare ? '🌟 A RARE STOP! ' : '🧭 '}${E.n}, at ${st.at}: ${st.q} Open the expedition map on the Expeditions page to give your orders: "${st.a}" or "${st.b}". If you do not choose before the next stop, they play it safe.`);
        if (x.jt) for (const v of x.jt.on || []) note(W, v, 'economy', `🧭 Joint ${E.n.toLowerCase()}, at ${st.at}: ${st.q} Cast your vote on the Expeditions page.`); }
      if (x.jt && x.jt.inv) for (const v of Object.keys(x.jt.inv)) if (x.jt.inv[v] <= W.now || T.st.length >= T.f.length) { delete x.jt.inv[v]; const m = W.A[v]; if (m && m.exinv) m.exinv = m.exinv.filter(i => i.u !== u); ch = true; }
      if (ch && x.jt) jtSync(W, u, x);
      return ch; }
    if (x.trek) { const last = x.trek.st[x.trek.st.length - 1]; if (last && !last.pick && last.vo && !x.with) jtTally(W, u, x, last, rng); if (last && !last.pick) { trekOrder(W, u, x, last, 'safe', rng); last.auto = 1; trekMo(x, -1); last.mo = x.trek.mo; } if (x.jt && W.now >= x.end) jtSync(W, u, x); }
    if (!x.trek && !x.evDone && x.c && W.now >= x.t + (x.end - x.t) / 2 && W.now < x.end) { x.evDone = 1; if (rng() < EXP.evChance) { const i = Math.floor(rng() * E.ev.length); x.ev = { i, pick: null }; note(W, u, 'economy', `🧭 ${E.n}: ${E.ev[i][0]} Choose on the Operations page before it returns: "${E.ev[i][1]}" or "${E.ev[i][2]}".`); } return true; }
    if (W.now < x.end) return false; n.exped = null;
    const cash0 = n.cash;
    const legacy = !x.c, risk = has(EXRISK, x.risk) ? x.risk : 'standard', R = EXRISK[risk], push = x.trek ? trekMods(x).bold >= 2 : !!(x.ev && x.ev.pick === 'push');
    const TM = x.trek ? trekMods(x) : null, paid = x.c || E.cost.cash, O = expedOdds(W, u, x.k, risk, x.trek ? false : push), lc = E.n.toLowerCase(), jn = x.with ? (x.pn || 1) : x.jt ? (x.jt.on || []).length : 0, JR = jn && x.trek ? seedR(x.trek.seed ^ 0x9e37) : rng, roll = JR(); let txt, art = null; // everyone on a joint trip shares one roll of the dice
    if (TM) { O.lose = clamp(O.lose + TM.d, .01, .75); O.mult *= TM.m; } if (jn) { O.lose = clamp(O.lose - EXJT.d * jn, .01, .75); O.mult *= 1 + EXJT.m * jn; O.leg *= 1 + EXJT.leg * jn; } if (x.late) O.mult *= Math.max(.25, 1 - EXLATE * x.late); if (x.night) O.leg *= EXNIGHT.leg; if (EXLEAD[x.lead] && EXLEAD[x.lead].leg) O.leg *= EXLEAD[x.lead].leg;
    const giveArt = () => { const own = n.arts || {}, pool = ARTS.filter(a => a.k === x.k && !own[a.id]); if (!pool.length) return null; const a = pool[Math.floor(rng() * pool.length)]; n.arts = { ...own, [a.id]: W.now }; return a; };
    const pay = v => { v = Math.round(v); n.tally = n.tally || {}; n.tally.exV = (n.tally.exV || 0) + v; /* Treasure Hunter record */ const sh = E.share, rv = E.res === 'tech' ? 'goods' : E.res; let parts = [], note = '';
      if (sh && RES[rv]) { /* the resource part is at most two days of what the nation itself makes or uses (never under 20,000), and never more than its warehouses have room for; the rest of the find's value comes as cash, so a rich nation no longer brings home a month of the whole world's supply */ const pr_ = production(W, u)[rv] || 0, cs_ = consumption(n)[rv] || 0, lim = Math.max(20000, Math.round(Math.max(pr_, cs_) * 288)), room = storeOn(W) && STORE.res.includes(rv) ? Math.max(0, storeRoom(W, u, rv)) : Infinity; const full = Math.round(v * sh / RES[rv].p), amt = Math.max(0, Math.min(full, lim, room)), extra = full - amt; if (amt > 0) { n.res[rv] = (n.res[rv] || 0) + amt; parts.push(`${num(amt)} ${rv}`); } v -= Math.round(full * RES[rv].p); if (extra > 0) { const sold = Math.round(extra * RES[rv].p * STORE.sellF); v += sold; note = ` (including ${money(sold)} for ${num(extra)} more ${rv} your warehouses had no room for, sold on the world market)`; } }
      n.cash += v; parts.push(money(v) + note); return parts.join(' and '); };
    if (x.back != null) { const got = pay(x.back); txt = `↩ The ${lc} turned back${x.backAt ? ` at ${x.backAt}` : ''} and came home safe with ${got}.`; }
    else if (roll < O.lose) { /* Dec 3: a lost team is a team, not a slice of the army. The loss is a fixed number of people (never more than the old share, so small nations lose no more than before) and the nation takes it harder in approval instead. */ const tl = Math.round(Math.min(Math.round((n.troops || 0) * R.tr * (push ? 1.5 : 1)), Math.round((R.team || 250) * (push ? 1.5 : 1))) * (hasRole(x, 'med') ? .5 : 1)); n.troops = Math.max(0, (n.troops || 0) - tl); n.approval = clamp(n.approval - 4, 0, 100);
      txt = `💀 Disaster: ${E.boom}. The ${lc} was lost${tl ? ` along with ${num(tl)} troops` : ''}. The nation mourns.`; }
    else if (roll < O.lose + O.empty) { const r = Math.round(paid * EXP.refund); n.cash += r; txt = `The ${lc} came back empty-handed. Selling off the gear got back ${money(r)}.`; }
    else if (!legacy && JR() < O.leg) { const v = paid * EXP.legX * O.mult, got = pay(v); art = giveArt(); n.tally.exLeg = (n.tally.exLeg || 0) + 1; n.approval = clamp(n.approval + 5, 0, 100); gainXP(W, u, 60);
      let tl = 0; if (E.res === 'tech') { tl = Math.max(2, Math.round((n.tech || 0) * .02)); n.tech = (n.tech || 0) + tl; }
      txt = `🌟 LEGENDARY FIND: ${E.leg[0]}! The ${lc} discovered ${E.leg[1]}: ${got}${tl ? `, and ${tl} tech levels` : ''}${art ? `, plus the ${art.n}` : ''}. +5 approval, +60 XP.`;
      pushOut(W, u, { type: 'news', x: `🌟 ${n.name}'s ${lc} has made a legendary find: ${E.leg[0].toLowerCase()}!` }); W.news.push(`🌟 ${n.name}'s ${lc} has made a legendary find: ${E.leg[0].toLowerCase()}!`); }
    else { const rich = JR() < EXP.rich, v = legacy ? Math.max(paid * 1.3, (300 + rng() * 500) * 100) : paid * O.mult * (.8 + rng() * .8) * (rich ? 2 : 1), got = pay(v);
      if (!legacy && rng() < EXP.art) { art = giveArt(); if (art) { n.approval = clamp(n.approval + 3, 0, 100); n.stability = clamp(n.stability + 2, 0, 100); gainXP(W, u, 40); } }
      let tech = ''; if (E.res === 'tech' && rng() < R.tech * (push ? 1.5 : 1)) { n.tech = (n.tech || 0) + 1; tech = ` Breakthrough: tech level ${n.tech}!`; }
      txt = `${rich ? '💰 Rich find!' : '✅ Success.'} The ${lc} brought back ${got}.${tech}${art ? ` They also found the ${art.n} (+3 approval, +2 stability, +40 XP).` : ''}`; }
    if (x.trek) { const res = x.back != null ? 'back' : roll < O.lose ? 'lost' : roll < O.lose + O.empty ? 'empty' : /^🌟/.test(txt) ? 'leg' : /^💰/.test(txt) ? 'rich' : 'win'; let chap = 0, fell = null;
      if ((res === 'win' || res === 'rich' || res === 'leg') && EXSTORY[x.k] && x.crew) { const cur = (n.exch || {})[x.k] || 0; if (cur < 3) { chap = cur + 1; n.exch = { ...(n.exch || {}), [x.k]: chap }; if (chap === 3) { const b = Math.round(paid); n.cash += b; gainXP(W, u, 80); txt += ` 📖 Story complete: ${EXSTORY[x.k].t}. The patrons paid a ${money(b)} bonus.`; } } } // each find in a region turns the next page of its story; finishing all three pays the trip's cost again, once
      if (x.crew && Array.isArray(n.excrew)) { const hurt = new Set(x.trek.st.map(z => z.hurt).filter(Boolean)); n.excrew = n.excrew.map(m => x.crew.includes(m.n) ? { ...m, t: (m.t || 0) + 1, h: hurt.has(m.n) ? 1 : 0 } : m);
        if (res === 'lost') { fell = x.crew[Math.floor(rng() * x.crew.length)]; const gone = n.excrew.find(m => m.n === fell); n.excrew = n.excrew.filter(m => m.n !== fell); n.exfallen = [{ n: fell, r: gone ? gone.r : 0, trips: gone ? gone.t : 0, k: x.k, t: W.now }, ...(n.exfallen || [])].slice(0, 8); crewGet(n, rng, W.now); } }
      const got = Math.round(n.cash - cash0); n.exlast = { k: x.k, risk, t: x.t, end: W.now, trek: x.trek, back: x.back != null ? 1 : 0, txt, res, got, paid, art: art ? art.n : null, lead: x.lead, gear: x.gear, crew: x.crew, pals: jn ? (x.with ? [x.with] : [...(x.jt.on || [])]) : undefined, ch: chap || undefined, fell: fell || undefined };
      n.exhist = [{ ...n.exlast, trek: { seed: x.trek.seed, w: x.trek.w, f: x.trek.f, mo: x.trek.mo || 0, rv: x.trek.rv, st: x.trek.st.map(z => ({ ic: z.ic, at: z.at, q: z.q, a: z.a, b: z.b, c: z.c, pick: z.pick, r: z.r, out: z.out, auto: z.auto, gr: z.gr, hurt: z.hurt, agree: z.agree })) } }, ...(n.exhist || [])].slice(0, TREK.hist); }
    n.tally = n.tally || {}; n.tally.exped = (n.tally.exped || 0) + 1; n.expd = { ...(n.expd || {}), [x.k]: ((n.expd || {})[x.k] || 0) + 1 }; gainXP(W, u, R.xp);
    { const rs = x.back != null ? 'back' : roll < O.lose ? 'lost' : roll < O.lose + O.empty ? 'empty' : /^🌟/.test(txt) ? 'leg' : 'win', good = rs === 'win' || rs === 'leg';
      let ep = rs === 'lost' ? 5 : rs === 'back' ? EXGUILD.ep.back : EXGUILD.ep[risk] || 15; if (rs === 'leg') ep += EXGUILD.ep.leg; if (jn) ep += EXGUILD.ep.joint;
      if (rs !== 'lost') ctBump(W, u, 'go', 1, x.k); if (good) { ctBump(W, u, 'find', 1); if (risk === 'daring') ctBump(W, u, 'daring', 1); }
      if (x.trek && x.trek.st.length >= 3 && x.trek.st.every(z => z.pick && !z.auto)) ctBump(W, u, 'three', 1);
      if (jn) { n.tally.exJ = (n.tally.exJ || 0) + 1; if (rs !== 'lost') ctBump(W, u, 'joint', 1); const pals = x.with ? [x.with] : (x.jt.on || []); txt += ` 🤝 A joint trip with ${pals.map(v => (W.A[v] || {}).name || 'a partner').join(' and ')}: ${Math.round(EXJT.m * jn * 100)}% bigger haul.`; }
      epAdd(W, u, ep); if (rs !== 'lost') wexAdd(W, u, ep); txt += ` +${ep} guild points.`; }
    const L = expLvl(n, x.k); if (L > O.lvl) txt += ` Your teams are now level ${L} at ${E.n.toLowerCase()}s: safer trips and better finds.`;
    if (art && expArts(n) === ARTS.length) txt += ' You now own every artifact in the world!';
    log(n, txt, W); note(W, u, 'economy', txt); achCheck(W, u); return true;
  }

  // ================= rebel camps =================
  const campAt = (W, h) => (W.CAMPS || []).find(c => c.h === +h && c.until > W.now) || null;
  const campDef = (W, u, c) => { const n = W.A[u], L = CAMP.lv[c.lv] || CAMP.lv[0]; return Math.max(60, Math.min(troopCap(n) * L.f, L.g ? (n.troops || 0) * L.g : Infinity)) * techF(n) * (P[c.h] && P[c.h].m ? 1.25 : 1); };
  const campLoot = (W, u, c) => Math.round(expUnit(W.A[u]) * (CAMP.lv[c.lv] || CAMP.lv[0]).loot);
  function campPlan(W, u, h, X) { const n = W.A[u], c = campAt(W, h); if (!n || !c) return null; X = Math.max(0, Math.min(n.troops || 0, Math.floor(X == null ? (n.troops || 0) * .8 : X)));
    const atk = X * atkMult(n), def = campDef(W, u, c); let w = 0; for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) if (atk * (.85 + .3 * (i + .5) / 20) > def * (.9 + .2 * (j + .5) / 20)) w++;
    const base = atkCost(W, X); return { X, atk: Math.round(atk), def: Math.round(def), loss: Math.min(X, Math.round(X * def / Math.max(1, atk + def) * CAMP.lossA)) /* Dec 8: shown before the raid, since troops are lost win or lose */, chance: w / 400, loot: campLoot(W, u, c), lv: c.lv, cost: { cash: Math.round(base.cash * CAMP.costF), oil: Math.ceil(base.oil * CAMP.costF), food: Math.ceil(base.food * CAMP.costF) }, need: Math.ceil(def / Math.max(.01, atkMult(n))) }; }
  function campAttack(W, u, h, X, rng) { const n = W.A[u]; if (!n) fail('Found a nation first.'); h = Number(h); const c = campAt(W, h); if (!c) fail('There is no rebel camp there any more.');
    n.cd = n.cd || {}; if ((n.cd.camp || 0) > W.now) fail(`Your forces are regrouping. You can raid another camp in ${fmtT(n.cd.camp - W.now)}.`);
    X = Math.floor(Number(X)); if (!(X >= CAMP.minX) || X > (n.troops || 0)) fail(`Send at least ${CAMP.minX} troops, and no more than you have.`);
    const pl = campPlan(W, u, h, X), L = CAMP.lv[c.lv] || CAMP.lv[0]; if (n.cash < pl.cost.cash || (n.res.oil || 0) < pl.cost.oil || (n.res.food || 0) < pl.cost.food) fail(`This raid needs ${money(pl.cost.cash)}, ${num(pl.cost.oil)} oil and ${num(pl.cost.food)} food.`);
    n.cash -= pl.cost.cash; n.res.oil -= pl.cost.oil; n.res.food -= pl.cost.food; n.cd.camp = W.now + tq(W, CAMP.cdMin * MIN);
    const atk = X * atkMult(n) * (.85 + rng() * .3), def = campDef(W, u, c) * (.9 + rng() * .2), win = atk > def, ra = def / (atk + def), lossA = Math.min(X, Math.round(X * ra * CAMP.lossA));
    n.troops -= lossA; const R = { h, lv: c.lv, name: L.n, X, win, atk: Math.round(atk), def: Math.round(def), lossA, loot: 0, res: null, xp: 0 };
    if (win) { const cash = Math.round(pl.loot * (.8 + rng() * .4)); n.cash += cash; R.loot = cash; const rk = ['steel', 'oil', 'goods', 'food'][Math.floor(rng() * 4)], want = Math.round(cash * .25 / RES[rk].p), room = storeOn(W) && STORE.res.includes(rk) ? Math.max(0, storeRoom(W, u, rk)) : Infinity, amt = Math.max(0, Math.min(want, room)); if (amt > 0) { n.res[rk] = (n.res[rk] || 0) + amt; R.res = { k: rk, n: amt }; }
      R.xp = L.xp; gainXP(W, u, L.xp); n.tally = n.tally || {}; n.tally.camps = (n.tally.camps || 0) + 1; n.tally.cl = { ...(n.tally.cl || {}) }; n.tally.cl[c.lv || 0] = (n.tally.cl[c.lv || 0] || 0) + 1; const i = W.CAMPS.indexOf(c); if (i >= 0) W.CAMPS.splice(i, 1); W.campch = true;
      news(W, u, `${L.ic} ${n.name} stormed the ${L.n.toLowerCase()} at ${pname(h)} and scattered the rebels.`); log(n, `Your troops took the ${L.n.toLowerCase()} at ${pname(h)}: ${money(cash)}${R.res ? ` and ${num(amt)} ${rk}` : ''} seized, ${num(lossA)} troops lost.`, W); }
    else { gainXP(W, u, 5); R.xp = 5; log(n, `Your raid on the ${L.n.toLowerCase()} at ${pname(h)} was beaten back: ${num(lossA)} troops lost.`, W); }
    touch(W, u); return { msg: win ? `Victory! The ${L.n.toLowerCase()} fell: ${money(R.loot)} seized.` : `The rebels held. ${num(lossA)} troops lost.`, camp: R }; }
  // the server calls this now and then: a new camp on a random unclaimed province, and old camps pack up
  function campSpawn(W, rng) { const R = rng || Math.random; if (!W.CAMPS) return false; let ch = false; for (let i = W.CAMPS.length - 1; i >= 0; i--) if (W.CAMPS[i].until <= W.now || W.OWN[W.CAMPS[i].h]) { W.CAMPS.splice(i, 1); ch = true; }
    const capN = CAMP.perPlayer === false ? CAMP.max : Math.min(Math.max(20, CAMP.max), Math.max(CAMP.max, Object.values(W.A).filter(v => !v.ai).length + 2)); /* at least one camp for every player, up to 20 */ if (W.CAMPS.length < capN) { const free = []; for (let h = 0; h < P.length; h++) if (P[h] && !W.OWN[h] && !W.CAMPS.some(c => c.h === h)) free.push(h);
      if (free.length) { /* camps go where players are missing them: find the player with the fewest camps within reach of their capital, and put the new one on free land next to their territory */
        const pl = Object.keys(W.A).filter(v => !W.A[v].ai && W.A[v].cap != null && P[W.A[v].cap]); let pool = null;
        if (pl.length && R() < .8) { const cnt = v => W.CAMPS.filter(c => kmBetween(c.h, W.A[v].cap) <= CAMP.near).length, lo = Math.min(...pl.map(cnt)), want = pl.filter(v => cnt(v) === lo), v = want[Math.floor(R() * want.length)];
          const mine = new Set(hexesOf(W, v).map(Number)), next = free.filter(h => land(h).some(k => mine.has(+k))); if (next.length) pool = next; else { const cl = free.filter(h => kmBetween(h, W.A[v].cap) <= CAMP.near); if (cl.length) pool = cl; } }
        if (!pool) { const near = free.filter(h => land(h).some(k => W.OWN[k])); pool = near.length >= 3 && R() < .7 ? near : free; }
        const h = pool[Math.floor(R() * pool.length)], r = R(); W.CAMPS.push({ h, lv: r < .5 ? 0 : r < .85 ? 1 : 2, t: W.now, until: W.now + tq(W, CAMP.lifeH * HOUR) }); ch = true; } }
    if (ch) W.campch = true; return ch; }

  // ================= Dec 10: WILD LAND =================
  // Unclaimed land on a nation's border turns dangerous if it is left alone. After WILD.banditH hours bandits gather there and raid the
  // neighbouring nations every WILD.raidH hours (a little cash and one resource); after WILD.smugH hours smugglers cut those nations' tax take;
  // after WILD.wlD days a pocket may raise a warlord: a Warlord fortress (a lv-3 rebel camp anyone can storm) that attacks its weakest
  // neighbour once a day and can take a border province from a nation whose army is thin. Settling the land ends all of it.
  // Exempt: computer nations, nations under WILD.newD days old or with fewer than WILD.minP provinces, vacation mode, and nations at their land limit.
  // State: W.WILD[h] = { t: first seen next to a player, wl: { t, next } }. Each nation keeps a summary in n.wild for its own screens. Admin switch: config.wild.
  const WILD = { warnH: 18, banditH: 24, raidH: 12, smugH: 48, smugCut: .02, smugMax: .1, wlD: 4, wlPerDay: .1, wlEveryH: 24, wlLifeD: 7, raidCash: .01, raidCashCap: 1, raidRes: .03, newD: 3, minP: 5, thin: .25, takeP: .5, fight: .01, openMax: 1, wlMax: 4, takeMinP: 12 }; /* only GAPS count: unclaimed land with at most openMax unclaimed neighbours (the open frontier is left alone); at most wlMax warlords in the world and one next to any nation; land is only taken from nations with takeMinP+ provinces */
  const wildTaxF = n => { const k = (n && n.wild && n.wild.s) || 0; return k > 0 ? 1 - Math.min(WILD.smugMax, WILD.smugCut * k) : 1; };
  const wildOk = (W, u) => { const n = W.A[u]; if (!n || n.ai || n.cap == null || !n.hexes) return false; if ((n.created || 0) > W.now - WILD.newD * 864e5) return false; if (landCount(W, u) < WILD.minP) return false; if (n.vac > W.now) return false; let r; try { r = landRoom(W, u); } catch (e) { r = Infinity; } return r > 0; };
  function wildStep(W, rng) { const R = rng || Math.random; if (!W.WILD) return false; let ch = false; const now = W.now, HR = HOUR;
    if (W.cfg.wild === false) { if (Object.keys(W.WILD).length) { for (const k of Object.keys(W.WILD)) delete W.WILD[k]; ch = true; } for (const [u, n] of Object.entries(W.A)) if (n && n.wild) { delete n.wild; touch(W, u); } return ch; }
    const ok = {}; const okU = u => (ok[u] != null ? ok[u] : (ok[u] = wildOk(W, u)));
    const nb = {}; for (let h = 0; h < P.length; h++) { if (!P[h] || W.OWN[h]) continue; const js = land(h); if (js.length < 2) continue; let open = 0; const us = new Set(); for (const k of js) { const o = owner(W, k); if (!o) open++; else if (okU(o)) us.add(o); } if (open > WILD.openMax || !us.size) continue; nb[h] = [...us]; }
    for (const h of Object.keys(W.WILD)) if (!nb[h] && !(W.WILD[h].wl && !W.OWN[h] && campAt(W, +h))) { delete W.WILD[h]; ch = true; } // a warlord stays until his land is settled or his fortress falls
    for (const h of Object.keys(nb)) if (!W.WILD[h]) { W.WILD[h] = { t: now }; ch = true; }
    const per = {}; for (const [h, us] of Object.entries(nb)) { const e = W.WILD[h], age = now - e.t; for (const u of us) (per[u] = per[u] || []).push({ h: +h, age, e }); }
    // warlords: pockets old enough may raise one; a warlord whose fortress was stormed (or ran out) is gone and the pocket starts over
    for (const [h, e] of Object.entries(W.WILD)) { if (e.wl) { if (!campAt(W, +h) || (W.CAMPS || []).find(c => c.h === +h && c.lv !== 3 && c.until > now)) { W.WILD[h] = { t: now }; ch = true; } continue; }
      if (now - e.t < WILD.wlD * 864e5 || !W.CAMPS || W.cfg.camps === false || campAt(W, +h)) continue; const hr = Math.floor(now / HR); if (e.c === hr) continue; e.c = hr; ch = true;
      const wlN = Object.values(W.WILD).filter(x => x.wl).length, near = (nb[h] || []).some(u => Object.entries(W.WILD).some(([k, x]) => x.wl && (nb[k] || []).includes(u)));
      if (wlN < WILD.wlMax && !near && R() < WILD.wlPerDay / 24) { e.wl = { t: now, next: now + tq(W, WILD.wlEveryH * HR) }; W.CAMPS.push({ h: +h, lv: 3, t: now, until: now + tq(W, WILD.wlLifeD * 864e5), wl: 1 }); W.campch = true;
        for (const u of nb[h]) note(W, u, 'attack', `⚔️ A warlord has taken over ${pname(+h)}, unclaimed land on your border. Once a day his army attacks his weakest neighbour and can seize a border province from a nation with a thin army. Storm his fortress (World map or Military → Rebel camps) or keep your army strong.`);
        news(W, nb[h][0], `⚔️ A warlord has seized the unclaimed land at ${pname(+h)}.`); } }
    // warlord attacks
    for (const [h, e] of Object.entries(W.WILD)) { if (!e.wl || now < e.wl.next || !nb[h]) continue; e.wl.next = now + tq(W, WILD.wlEveryH * HR); ch = true;
      const vs = nb[h].map(u => ({ u, r: (W.A[u].troops || 0) / Math.max(1, troopCap(W.A[u])) })).sort((a, b) => a.r - b.r), v = vs[0]; if (!v) continue; const n = W.A[v.u];
      const mine = land(+h).filter(k => owner(W, k) === v.u && k != n.cap && !(n.outposts && n.outposts[k]));
      if (v.r < WILD.thin && mine.length && landCount(W, v.u) >= WILD.takeMinP && R() < WILD.takeP) { const k = mine[Math.floor(R() * mine.length)], nm = pname(k); if (idleDrop(W, v.u, k)) { note(W, v.u, 'attack', `⚔️ The warlord at ${pname(+h)} overran ${nm}. It is unclaimed land now. Your army is thin: build it up, or storm his fortress.`); news(W, v.u, `⚔️ The warlord at ${pname(+h)} seized ${nm} from ${n.name}.`); } }
      else { const lost = Math.round((n.troops || 0) * WILD.fight); n.troops = Math.max(0, (n.troops || 0) - lost); touch(W, v.u); note(W, v.u, 'attack', `⚔️ Your troops fought off the warlord at ${pname(+h)}: ${num(lost)} soldiers lost. He will try again tomorrow until his fortress is stormed.`); } }
    // bandits, smugglers, warnings and the summary each nation sees
    for (const [u, n] of Object.entries(W.A)) { if (!n || n.ai) continue; const L = per[u] || [];
      if (!L.length) { if (n.wild) { delete n.wild; touch(W, u); } continue; }
      const b = L.filter(x => x.age >= WILD.banditH * HR), sm = L.filter(x => x.age >= WILD.smugH * HR).length, wl = L.filter(x => x.e.wl).length, warn = L.filter(x => x.age >= WILD.warnH * HR && x.age < WILD.banditH * HR);
      if (warn.length && !((n.wildW || 0) > now - 24 * HR)) { n.wildW = now; const x = warn.sort((a, c) => c.age - a.age)[0]; note(W, u, 'attack', `🏴 Bandits are gathering in ${pname(x.h)}, unclaimed land on your border. Settle it within ${fmtT(WILD.banditH * HR - x.age)} or they start raiding you${warn.length > 1 ? ` (${warn.length} pockets like it)` : ''}. Left longer, smugglers cut your taxes and a warlord can rise.`); }
      if (b.length && now >= (n.wildR || 0) + tq(W, WILD.raidH * HR)) { n.wildR = now; const x = b[Math.floor(R() * b.length)], cash = Math.max(0, Math.round(Math.min((n.cash || 0) * WILD.raidCash, expUnit(n) * WILD.raidCashCap))), rk = ['food', 'oil', 'steel', 'goods'][Math.floor(R() * 4)], amt = Math.max(0, Math.round((n.res[rk] || 0) * WILD.raidRes));
        n.cash -= cash; n.res[rk] = Math.max(0, (n.res[rk] || 0) - amt); note(W, u, 'attack', `🏴 Bandits from ${pname(x.h)} raided your border: ${money(cash)}${amt ? ` and ${num(amt)} ${rk}` : ''} stolen. They raid every ${WILD.raidH} hours until you settle ${b.length > 1 ? `the ${b.length} unclaimed pockets on your border` : 'that land'}.`); log(n, `Bandits from ${pname(x.h)} stole ${money(cash)}${amt ? ` and ${num(amt)} ${rk}` : ''}.`, W); }
      const sum = { p: L.length, b: b.length, s: sm, w: wl, r: b.length ? (n.wildR || now) + tq(W, WILD.raidH * HR) : 0, nx: L.filter(x => x.age < WILD.banditH * HR).map(x => x.e.t + WILD.banditH * HR).sort((a, c) => a - c)[0] || 0, hs: L.sort((a, c) => c.age - a.age).slice(0, 6).map(x => x.h) };
      if (JSON.stringify(sum) !== JSON.stringify(n.wild || null)) { n.wild = sum; touch(W, u); } }
    if (ch) W.wildch = true; return ch; }

  // ================= Dec 6: WORLD WAR =================
  // When nations from three or more alliances are at war with nations from other alliances, the world is at war: every battle and strike
  // earns double experience and captured provinces yield 50% more loot. The server checks this every minute and announces it.
  const WWX = { blocs: 3, xp: 2, loot: 1.5 };
  const wwOn = W => !!(W && W.WW && W.WW.on && W.cfg.ww !== false);
  function wwOf(W) { const inv = new Set(), pairs = new Set();
    for (const [u, n] of Object.entries(W.A)) { if (!n || n.ai) continue; const b = blocOf(W, u); if (!b) continue;
      for (const v of Object.keys(n.rel || {})) { const m = W.A[v]; if (!m || m.ai || v === u) continue; const b2 = blocOf(W, v); if (!b2 || b2.id === b.id || !atWar(W, u, v)) continue; inv.add(b.id); inv.add(b2.id); pairs.add([b.id, b2.id].sort().join('|')); } }
    const ids = [...inv]; return { on: ids.length >= WWX.blocs, blocs: ids.map(id => (W.B[id] || {}).name || '?').sort(), n: ids.length, wars: pairs.size }; }
  const wwXP = (W, u, x) => { if (wwOn(W) && x > 0) gainXP(W, u, Math.round(x * (WWX.xp - 1))); };

  // ================= Dec 6: PIRATE FLEETS =================
  // Neutral pirate fleets anchor off coasts. Every hour each one raids the nation that owns the shore it is anchored at, unless that nation's
  // navy is too strong for it; what it steals goes into its hoard. Any nation with a coast can send warships to hunt one down: win and you
  // keep a bounty plus the whole hoard. No war is needed and no aggression is added.
  const PIRATE = { max: 5, everyH: 3, lifeH: 24, raidMin: 60, cdMin: 30, minShips: 3, oilPer: 2,
    lv: [{ n: 'Pirate sloop', ic: '🏴\u200d☠️', ships: 6, bounty: 1.5, bmax: 2.5e8, xp: 30, steal: .004, max: 2e8 }, { n: 'Pirate frigate', ic: '🏴\u200d☠️', ships: 18, bounty: 3.5, bmax: 7.5e8, xp: 60, steal: .008, max: 6e8 }, { n: 'Pirate armada', ic: '🏴\u200d☠️', ships: 45, bounty: 8, bmax: 2e9, xp: 120, steal: .015, max: 2e9 }] }; // bounties are capped so pirates never become a money printer for the richest nations
  const pirAt = (W, id) => (W.PIR || []).find(p => p.id === id && p.until > W.now) || null;
  const pirDef = p => { const L = PIRATE.lv[p.lv] || PIRATE.lv[0]; return L.ships * 25 * (1 + .15 * (p.lv || 0)); };
  function pirPlan(W, u, id, S_) { const n = W.A[u], p = pirAt(W, id); if (!n || !p) return null; S_ = Math.max(0, Math.min(n.ships || 0, Math.floor(S_ == null ? (n.ships || 0) * .8 : S_)));
    const atk = S_ * 25 * techF(n), def = pirDef(p); let w = 0; for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) if (atk * (.85 + .3 * (i + .5) / 20) > def * (.9 + .2 * (j + .5) / 20)) w++;
    const L = PIRATE.lv[p.lv] || PIRATE.lv[0]; return { S: S_, atk: Math.round(atk), def: Math.round(def), chance: w / 400, bounty: Math.round(Math.min(L.bmax, expUnit(n) * L.bounty)), hoard: Math.round(p.hoard || 0), oil: S_ * PIRATE.oilPer, need: Math.ceil(def / (25 * techF(n))), lv: p.lv }; }
  function pirHunt(W, u, id, S_, rng) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const p = pirAt(W, String(id)); if (!p) fail('That pirate fleet is gone.');
    if (!hasCoast(W, u)) fail('You need a coastal province to send your navy out.'); n.cd = n.cd || {}; if ((n.cd.pirate || 0) > W.now) fail(`Your fleet is refitting. It can hunt again in ${fmtT(n.cd.pirate - W.now)}.`);
    S_ = Math.floor(Number(S_)); if (!(S_ >= PIRATE.minShips) || S_ > (n.ships || 0)) fail(`Send at least ${PIRATE.minShips} warships, and no more than you have.`);
    const pl = pirPlan(W, u, p.id, S_), L = PIRATE.lv[p.lv] || PIRATE.lv[0]; if ((n.res.oil || 0) < pl.oil) fail(`The fleet needs ${num(pl.oil)} oil.`);
    n.res.oil -= pl.oil; n.cd.pirate = W.now + tq(W, PIRATE.cdMin * MIN); const R = rng || Math.random;
    const atk = pl.atk * (.85 + R() * .3), def = pl.def * (.9 + R() * .2), win = atk > def, ra = def / (atk + def), lost = Math.min(S_, Math.round(S_ * ra * (win ? .25 : .45))); n.ships -= lost;
    const out = { id: p.id, h: p.h, lv: p.lv, name: L.n, S: S_, win, lost, cash: 0, xp: 0 };
    if (win) { const cash = Math.round(pl.bounty * (.8 + R() * .4)) + Math.round(p.hoard || 0); n.cash += cash; out.cash = cash; out.xp = L.xp; gainXP(W, u, L.xp); W.PIR.splice(W.PIR.indexOf(p), 1); W.pirch = true; n.tally = n.tally || {}; n.tally.pir = (n.tally.pir || 0) + 1;
      news(W, u, `⚓ ${n.name} sank the ${L.n.toLowerCase()} off ${pname(p.h)}${p.hoard ? ` and recovered ${moneyS(p.hoard)} of stolen treasure` : ''}.`); log(n, `Your fleet sank the ${L.n.toLowerCase()} off ${pname(p.h)}: ${money(cash)} recovered, ${lost} warship${lost === 1 ? '' : 's'} lost.`, W); }
    else { gainXP(W, u, 5); out.xp = 5; log(n, `The ${L.n.toLowerCase()} off ${pname(p.h)} beat your fleet back: ${lost} warship${lost === 1 ? '' : 's'} lost.`, W); }
    touch(W, u); return { msg: win ? `🏴\u200d☠️ The ${L.n.toLowerCase()} is sunk! ${money(out.cash)} recovered.` : `The pirates fought you off. ${lost} warship${lost === 1 ? '' : 's'} lost.`, pirate: out }; }
  // the server calls this now and then: new fleets appear off coasts (mostly off players' shores), old ones sail away
  function pirSpawn(W, rng) { const R = rng || Math.random; if (!W.PIR) return false; let ch = false; for (let i = W.PIR.length - 1; i >= 0; i--) if (W.PIR[i].until <= W.now) { W.PIR.splice(i, 1); ch = true; }
    if (W.PIR.length < PIRATE.max) { const taken = new Set(W.PIR.map(p => p.h)), pl = []; for (const [u, n] of Object.entries(W.A)) if (n && !n.ai && n.cap != null) for (const h of coastOf(W, u)) if (!taken.has(+h)) pl.push(+h);
      let pool = pl; if (!pool.length || R() < .2) { pool = []; for (let h = 0; h < P.length; h++) if (P[h] && isCoastal(h) && !taken.has(h)) pool.push(h); }
      if (pool.length) { const h = pool[Math.floor(R() * pool.length)], r = R(); W.PIR.push({ id: rid(), h, lv: r < .5 ? 0 : r < .85 ? 1 : 2, t: W.now, until: W.now + tq(W, PIRATE.lifeH * HOUR), hoard: 0, next: W.now + tq(W, PIRATE.raidMin * MIN) }); ch = true; } }
    if (ch) W.pirch = true; return ch; }
  // every hour each fleet raids the shore it is anchored off, unless that nation's navy is strong enough to scare it away; sometimes it moves on
  function pirRaid(W, rng) { const R = rng || Math.random; let ch = false;
    for (const p of W.PIR || []) { if (p.until <= W.now || (p.next || 0) > W.now) continue; p.next = W.now + tq(W, PIRATE.raidMin * MIN); ch = true; const L = PIRATE.lv[p.lv] || PIRATE.lv[0], u = owner(W, p.h), n = u && W.A[u];
      if (n && !shieldOn(W, n) && !(!n.ai && W.now - (n.created || 0) < (W.cfg.protectH || 0) * HOUR)) { const navy = n.ships || 0, scare = L.ships * 2;
        if (navy >= scare) { if (!n.ai && !p.warned) { p.warned = 1; note(W, u, 'war', `🏴\u200d☠️ A ${L.n.toLowerCase()} is anchored off ${pname(p.h)}, but your navy is too strong for it to raid you. Sink it for its bounty from the Military page.`); } }
        else { const f = 1 - navy / scare, take = Math.round(Math.min(L.max, Math.max(0, n.cash || 0) * L.steal * f)); if (take > 0) { n.cash -= take; p.hoard = (p.hoard || 0) + take; touch(W, u);
          if (!n.ai) note(W, u, 'war', `🏴\u200d☠️ Pirates off ${pname(p.h)} raided your coast and made off with ${moneyS(take)}. Hunt them down from the Military page to win it back (they have ${L.ships} ships).`); } } }
      if (R() < .25) { const near = []; for (let h = 0; h < P.length; h++) if (P[h] && isCoastal(h) && h !== p.h && kmBetween(h, p.h) < 1800 && !(W.PIR || []).some(q => q.h === h)) near.push(h); if (near.length) { p.h = near[Math.floor(R() * near.length)]; delete p.warned; } } }
    if (ch) W.pirch = true; return ch; }

  // ================= war games =================
  // Two players agree to a private one-hour battle. The server freezes their real nations (wgz) and runs the battle on copies, so this
  // part only handles the invitation. A frozen nation does not tick and cannot be attacked, struck or spied on.
  const wgFrozen = (W, n) => !!(n && (n.wgz || 0) > W.now);
  const wgOn = wgFrozen;
  function wargame(W, u, c) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const op = String(c.op || ''); n.wgin = n.wgin || {};
    for (const k of Object.keys(n.wgin)) if (n.wgin[k] < W.now - WARGAME.offerH * HOUR || !W.A[k]) delete n.wgin[k];
    if ((op === 'offer' || op === 'accept') && W.cfg && (W.cfg.fresh || W.cfg.chaos)) fail('War games are switched off during a season. They are back when the real world returns.');
    if (op === 'offer') { const v = String(c.v), d = W.A[v]; if (!d || v === u) fail('Pick another nation.'); if (d.ai) fail('Only nations run by players can join war games.'); if (wgFrozen(W, d)) fail(`${d.name} is already in war games.`); if (atWar(W, u, v)) fail('You are at war with them: this would not be a game.');
      d.wgin = d.wgin || {}; if (d.wgin[u] && d.wgin[u] > W.now - 10 * MIN) fail('You already invited them a few minutes ago.'); d.wgin[u] = W.now; note(W, v, 'war', `🎯 ${n.name} invites you to war games: a private one-hour battle between your two nations. Your real nations are frozen and get everything back afterwards. Accept on the Military page.`); touch(W, u, v); return { msg: `Invitation sent to ${d.name}.` }; }
    if (op === 'accept' || op === 'decline') { const v = String(c.v), d = W.A[v]; if (!n.wgin[v]) fail('That invitation is no longer open.'); delete n.wgin[v]; if (op === 'decline' || !d) { if (d) note(W, v, 'war', `${n.name} declined your war games invitation.`); touch(W, u); return { msg: 'Invitation declined.' }; }
      if (wgFrozen(W, d)) fail(`${d.name} has started war games with someone else.`); if (atWar(W, u, v)) fail('You are at war with them.'); if (d.wgin) delete d.wgin[u];
      W.wgStart = { a: v, b: u }; touch(W, u, v); return { msg: `War games with ${d.name} are starting.` }; }
    fail('Unknown war games order.'); }

  // ================= daily missions =================
  const dayKey = t => new Date(t).toISOString().slice(0, 10);
  const mReward = n => Math.round(Math.max(2e5, (n.gdp || 0) * .006));
  const aidMissionMin = n => Math.max(1e6, Math.round(mReward(n) * .1 / 1e6) * 1e6); // a tenth of what a mission pays
  function missionsFor(W, u) {
    const n = W.A[u], day = dayKey(W.now); if (n.mis && n.mis.day === day) return n.mis;
    let h = 0; for (const ch of u + day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const atWar_ = wars(W, u).length > 0, canGrow = (() => { const a = adminState(W, u); return atWar_ || !isFinite(a.cap) || a.used < a.cap; })(), pool = Object.keys(MISSIONS).filter(k => (!MISSIONS[k].war || atWar_) && !(k === 'exped' && rankOf(n.xp) < 1) && !(k === 'expand' && !canGrow));
    const pick = []; while (pick.length < 3 && pool.length) { h = (h * 1103515245 + 12345) >>> 0; pick.push(pool.splice(h % pool.length, 1)[0]); }
    n.mis = { day, list: pick.map(k => ({ k, p: 0, done: false, claimed: false })), bonus: false }; return n.mis;
  }
  function mTrack(W, u, k, amt) {
    const n = W.A[u]; if (!n) return; const m = missionsFor(W, u); let ch = false;
    for (const x of m.list) if (!x.done && x.k === k) { x.p = Math.min(MISSIONS[k].goal, x.p + amt); if (x.p >= MISSIONS[k].goal) { x.done = true; note(W, u, 'ready', `Daily mission complete: ${MISSIONS[k].n}. Claim your reward on the Projects page.`); } ch = true; }
    if (ch) touch(W, u);
  }
  function mState(W, u) { const n = W.A[u]; if (n.approval >= 70) mTrack(W, u, 'approval', 1); if (n.stability >= 65) mTrack(W, u, 'stability', 1); }
  // once a day, swap one unfinished mission for a different one (for missions you can't do right now, like settling land at your administration limit)
  function swapMission(W, u, i) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const m = missionsFor(W, u), x = m.list[Number(i)]; if (!x) fail('Unknown mission.');
    if (m.swap) fail('You can swap one mission a day. New missions arrive tomorrow.'); if (x.done || x.claimed) fail('That mission is already finished.');
    const atWar_ = wars(W, u).length > 0, have = new Set(m.list.map(y => y.k)), pool = Object.keys(MISSIONS).filter(k => !have.has(k) && (!MISSIONS[k].war || atWar_) && k !== 'expand' && !(k === 'exped' && rankOf(n.xp) < 1));
    if (!pool.length) fail('No other mission is available today.'); const k = pool[Math.floor(Math.random() * pool.length)]; m.list[Number(i)] = { k, p: 0, done: false, claimed: false }; m.swap = true; touch(W, u); mState(W, u);
    return { msg: `Mission swapped: ${MISSIONS[k].n}.` }; }
  function claimMission(W, u, i) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); const m = missionsFor(W, u), x = m.list[Number(i)]; if (!x) fail('Unknown mission.');
    if (!x.done) fail('That mission is not finished yet.'); if (x.claimed) fail('Already claimed.');
    const r = mReward(n); x.claimed = true; n.cash += r; gainXP(W, u, 30); n.tally = n.tally || {}; n.tally.missions = (n.tally.missions || 0) + 1; let msg = `Mission reward: ${money(r)} and 30 XP.`;
    if (m.list.every(y => y.claimed) && !m.bonus) { m.bonus = true; n.cash += r; gainXP(W, u, 50); msg += ` All three done — bonus ${money(r)} and 50 XP!`; }
    log(n, msg, W); achCheck(W, u); touch(W, u); return { msg };
  }

  // ================= achievements =================
  function achCheck(W, u) {
    const n = W.A[u]; if (!n) return; n.ach = n.ach || {}; const t = n.tally || {}, got = [];
    const test = { prov10: () => hexesOf(W, u).length >= 10, prov25: () => hexesOf(W, u).length >= 25, tech10: () => n.tech >= 10, tech20: () => n.tech >= 20, gdp1b: () => n.gdp >= 1e9, gdp10b: () => n.gdp >= 1e10,
      rich: () => n.cash >= 1e8, streak7: () => n.streak && n.streak.c >= 7, diplomat: () => allies(W, u).length >= 3, trader: () => (n.cnt.trades || 0) >= 50, wonder: () => Object.keys(n.wonders || {}).length > 0,
      nuclear: () => !!n.nuke, survivor: () => W.now - n.created >= 30 * 864e5, general: () => (n.gens || []).some(g => g.stars >= 5), senator: () => rankOf(n.xp) >= 4, president: () => rankOf(n.xp) >= 6,
      explorer: () => (t.exped || 0) >= 5, lawmaker: () => (n.laws || []).length >= 3, missions: () => (t.missions || 0) >= 30, dealmaker: () => (t.deals || 0) >= 5, firstWin: () => (t.wins || 0) >= 1, conqueror: () => (t.caps || 0) >= 1 };
    for (const k in test) if (!n.ach[k] && test[k]()) { achGrant(W, u, k); got.push(ACH[k][0]); }
    if (got.length) touch(W, u);
  }

  // ================= direct trade offers between nations =================
  const OFFER_KEYS = ['cash', 'food', 'oil', 'steel', 'goods'];
  // provinces can be part of a deal too (up to 3 a side). They are not held in escrow: ownership is checked again when the deal is accepted.
  const PROV_MAX = 3, PROV_LOCK = 24 * HOUR;
  const cleanBundle = b => { const o = {}; for (const k of OFFER_KEYS) { const v = Math.floor(Number((b || {})[k]) || 0); if (v < 0) fail('Amounts cannot be negative.'); if (v > 1e12) fail('That amount is too large.'); if (v) o[k] = v; }
    const pv = (b || {}).prov; if (pv != null) { if (!Array.isArray(pv)) fail('Choose provinces from the list.'); const l = [...new Set(pv.map(x => Math.floor(Number(x))))]; if (l.some(h => !(h >= 0) || !P[h])) fail('Unknown province.'); if (l.length > PROV_MAX) fail(`At most ${PROV_MAX} provinces per side.`); if (l.length) o.prov = l; } return o; };
  const bundleTxt = b => Object.keys(b).length ? Object.entries(b).map(([k, v]) => k === 'prov' ? v.map(h => pname(h)).join(' + ') : k === 'cash' ? money(v) : `${num(v)} ${k}`).join(' + ') : 'nothing';
  const hasBundle = (n, b) => Object.entries(b).every(([k, v]) => k === 'prov' || (k === 'cash' ? n.cash : n.res[k] || 0) >= v);
  // can nation u hand these provinces to nation v right now?
  function provCheck(W, u, v, list, out) {
    if (!list || !list.length) return null; const a = W.A[u], b = W.A[v];
    for (const h of list) { if (owner(W, h) !== u) return `${a.name} no longer owns ${pname(h)}.`; if (h == a.cap) return 'A capital can never be traded.'; if (a.ptrade && W.now - (a.ptrade[h] || 0) < PROV_LOCK) return `${pname(h)} changed hands less than 24 hours ago and can't be traded again yet.`; }
    if (hexesOf(W, u).length - list.length < 1) return `${a.name} can't give away all of its land.`;
    { const a = adminState(W, v); if (isFinite(a.cap) && a.used + list.length * ADMIN.colony > a.cap + (out || 0)) return `${b.name} doesn't have enough administration for that land (${a.used} of ${a.cap} used).`; }

    return null;
  }
  function moveProv(W, u, v, list) { const a = W.A[u], b = W.A[v]; for (const h of list || []) { xferDev(W, u, v, h, 0); delete a.hexes[h]; if (a.conq) delete a.conq[h]; b.hexes[h] = W.now; b.ptrade = b.ptrade || {}; b.ptrade[h] = W.now; }
    for (const x of [a, b]) if (x.ptrade) for (const k of Object.keys(x.ptrade)) if (W.now - x.ptrade[k] > PROV_LOCK) delete x.ptrade[k];
    if (list && list.length) { a.approval = clamp(a.approval - 3, 0, 100); W.OWN = computeOwn(W.A); } }
  const moveBundle = (from, to, b) => { for (const [k, v] of Object.entries(b)) { if (k === 'prov') continue; if (k === 'cash') { if (from) from.cash -= v; if (to) to.cash += v; } else { if (from) from.res[k] -= v; if (to) to.res[k] += v; } } };
  function canDeal(W, u, v) { const a = W.A[u], b = W.A[v]; if (atWar(W, u, v)) return 'You are at war.'; if (rogue(W, a) || rogue(W, b)) return 'Rogue states cannot trade.'; if (embargoed(W, a) || embargoed(W, b)) return 'A World Council embargo is in force.'; return null; }
  function offer(W, u, v, give, want) {
    const me = W.A[u], them = has(W.A, v) ? W.A[v] : null; if (!me) fail('Found a nation first.'); if (!them || v === u) fail('Choose another nation.');
    const why = canDeal(W, u, v); if (why) fail(why);
    give = cleanBundle(give); want = cleanBundle(want); if (!Object.keys(give).length || !Object.keys(want).length) fail('Offer something and ask for something in return. (To give for free, use aid.)');
    if ((give.prov || want.prov) && them.ai) fail('AI nations do not trade land. Provinces can only be traded with other players.');
    { const w1 = provCheck(W, u, v, give.prov, (want.prov || []).length) || provCheck(W, v, u, want.prov, (give.prov || []).length); if (w1) fail(w1); }
    me.offOut = me.offOut || []; them.offIn = them.offIn || []; if (me.offOut.length >= 5) fail('You can have at most 5 offers waiting.'); if (them.offIn.length >= 10) fail(`${them.name} has too many offers waiting.`);
    if (!hasBundle(me, give)) fail(`You do not have ${bundleTxt(give)}.`);
    moveBundle(me, null, give); // held in escrow until accepted, declined, cancelled or expired
    const id = rid(), o = { id, give, want, t: W.now, exp: W.now + tq(W, 24 * HOUR) };
    me.offOut.push({ ...o, to: v }); them.offIn.push({ ...o, from: u });
    note(W, v, 'diplo', `${me.name} offers ${bundleTxt(give)} for ${bundleTxt(want)}. Answer on the Diplomacy page.`); log(me, `Offered ${bundleTxt(give)} to ${them.name} for ${bundleTxt(want)}.`, W); touch(W, u, v);
    const held = { ...give }; delete held.prov;
    return { msg: `Offer sent to ${them.name}.${Object.keys(held).length ? ` Your ${bundleTxt(held)} is held until they answer (24 hours).` : ' They have 24 hours to answer.'}${give.prov ? ' Your provinces stay yours until they accept.' : ''}` };
  }
  const dropOffer = (W, id, fromU, toU, refund) => { const a = W.A[fromU], b = W.A[toU]; const o = a && (a.offOut || []).find(x => x.id === id); if (a) a.offOut = (a.offOut || []).filter(x => x.id !== id); if (b) b.offIn = (b.offIn || []).filter(x => x.id !== id); if (o && refund && a) moveBundle(null, a, o.give); return o; };
  function answerOffer(W, u, id, accept) {
    const me = W.A[u]; if (!me) fail('Found a nation first.'); const o = (me.offIn || []).find(x => x.id === id); if (!o) fail('That offer is no longer available.');
    const from = W.A[o.from]; if (!from) { me.offIn = me.offIn.filter(x => x.id !== id); touch(W, u); fail('That nation no longer exists.'); }
    if (!accept) { dropOffer(W, id, o.from, u, true); note(W, o.from, 'diplo', `${me.name} declined your offer of ${bundleTxt(o.give)} for ${bundleTxt(o.want)}.`); touch(W, u, o.from); return { msg: 'Offer declined.' }; }
    const why = canDeal(W, u, o.from); if (why) fail(why); if (!hasBundle(me, o.want)) fail(`You need ${bundleTxt(o.want)} to accept.`);
    { const w1 = provCheck(W, o.from, u, o.give.prov, (o.want.prov || []).length) || provCheck(W, u, o.from, o.want.prov, (o.give.prov || []).length); if (w1) fail(w1); }
    { const gp = (o.give.prov || []).length, wp = (o.want.prov || []).length; if (gp > wp && landRoom(W, u) < gp - wp) fail(landCapWhy(W, u, gp - wp) || 'That would take you over your land limit.'); if (wp > gp && landRoom(W, o.from) < wp - gp) fail(`${W.A[o.from] ? W.A[o.from].name : 'The other nation'} is at its land limit and cannot take that much land.`); }
    dropOffer(W, id, o.from, u, false); moveBundle(me, from, o.want); moveBundle(null, me, o.give); moveProv(W, o.from, u, o.give.prov); moveProv(W, u, o.from, o.want.prov);
    for (const x of [me, from]) { x.tally = x.tally || {}; x.tally.deals = (x.tally.deals || 0) + 1; }
    log(me, `Trade with ${from.name}: received ${bundleTxt(o.give)}, paid ${bundleTxt(o.want)}.`, W); log(from, `${me.name} accepted your offer: received ${bundleTxt(o.want)} for ${bundleTxt(o.give)}.`, W);
    note(W, o.from, 'diplo', `${me.name} accepted your trade: you received ${bundleTxt(o.want)}.`); news(W, u, o.give.prov || o.want.prov ? `🗺 Land changed hands: ${from.name} traded ${bundleTxt(o.give)} to ${me.name} for ${bundleTxt(o.want)}.` : `${me.name} and ${from.name} struck a trade deal.`);
    achCheck(W, u); achCheck(W, o.from); touch(W, u, o.from); return { msg: `Deal done: you received ${bundleTxt(o.give)}.` };
  }
  const RELEASE = { st: 6, ap: 5, cdMin: 60 };
  function releaseProv(W, u, h) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); h = Math.floor(Number(h)); if (!P[h] || owner(W, h) !== u) fail('That province is not yours.');
    if (h == n.cap) fail('You cannot release your capital.'); if (hexesOf(W, u).length <= 1) fail('You cannot release your last province.');
    delete n.hexes[h]; if (n.conq) delete n.conq[h]; if (n.dev) delete n.dev[h]; W.OWN = computeOwn(W.A); // no waiting between releases
    if (n.lh) n.lh = n.lh.map(x => [x[0], Math.max(0, x[1] - 1)]); // a released province never counts as land lost
    log(n, `You released ${pname(h)}. It is now free land anyone can settle.`, W); // no stability or approval penalty
    news(W, u, `🗺 ${n.name} gave up ${pname(h)}. The province is now free land.`); touch(W, u);
    return { msg: `${pname(h)} released. It is now free land.` };
  }
  function cancelOffer(W, u, id) { const me = W.A[u]; if (!me) fail('Found a nation first.'); const o = (me.offOut || []).find(x => x.id === id); if (!o) fail('That offer is no longer open.'); dropOffer(W, id, u, o.to, true); touch(W, u, o.to); return { msg: 'Offer withdrawn; your goods are back.' }; }
  function offersExpire(W, u) { const n = W.A[u]; let ch = false; for (const o of [...(n.offOut || [])]) if (W.now > o.exp || !W.A[o.to]) { dropOffer(W, o.id, u, o.to, true); note(W, u, 'diplo', `Your offer to ${W.A[o.to] ? W.A[o.to].name : 'a nation'} expired; your goods were returned.`); ch = true; }
    for (const o of [...(n.offIn || [])]) if (W.now > o.exp + 60e3 || !W.A[o.from]) { n.offIn = n.offIn.filter(x => x.id !== o.id); ch = true; } return ch; }

  // ================= flag and motto =================
  function setFlag(W, u, f, motto) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); f = f || {};
    const l = FLAG_LAYOUTS.includes(f.l) ? f.l : 'solid', e = FLAG_EMBLEMS.includes(f.e) ? f.e : 'none', c = (Array.isArray(f.c) ? f.c : []).slice(0, 4).map(x => FLAG_HEX.test(x) ? String(x).toLowerCase() : FLAG_COLORS[0]);
    while (c.length < 3) c.push(FLAG_COLORS[10]);
    const fl = { l, c, e }, int = (v, a, b) => { v = Math.round(+v); return v >= a && v <= b ? v : 0; };
    if (['stripes', 'vstripes', 'starsstripes'].includes(l) && int(f.sn, 3, 15)) fl.sn = int(f.sn, 3, 15);
    if (e !== 'none') { if (['c', 'k', 'h'].includes(f.ep)) fl.ep = f.ep; if (int(f.es, 1, 3)) fl.es = int(f.es, 1, 3); if (FLAG_HEX.test(f.ec)) fl.ec = String(f.ec).toLowerCase(); if (['stars', 'starring'].includes(e) && int(f.en, 1, 15)) fl.en = int(f.en, 1, 15); }
    if (f.fr && isChampion(n)) fl.fr = 1; // the champion's gold frame
    n.flag = fl; if (motto != null) { const m = String(motto).replace(/\s+/g, ' ').trim().slice(0, 60); n.motto = m; }
    touch(W, u); return { msg: 'Flag and motto saved.' };
  }
  // national animal (Dec 3): shown on the nation's card and profile. Free, change any time.
  function setAnimal(W, u, k) { const n = W.A[u]; if (!n) fail('Found a nation first.'); k = String(k || ''); if (k && !has(ANIMALS, k)) fail('Pick an animal from the list.'); /* has(): 'constructor' and friends are not animals */ if (k) n.animal = k; else delete n.animal; touch(W, u); return { msg: k ? `${ANIMALS[k][0]} The ${ANIMALS[k][1].toLowerCase()} is now your national animal.` : 'National animal cleared.' }; }
  // map colour: change once a day
  function setColor(W, u, col) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); const hcol = Object.entries(HONORS).find(([, H]) => H.color === col); if (hcol) { if (honorOf(n) !== hcol[0]) fail(`Only the ${hcol[1].n} can use this colour.`); } else if (CHAMP_COLORS.includes(col)) { if (!isChampion(n)) fail('Only past season champions can use this colour.'); } else if (!COLORS.includes(col)) fail('Pick a colour from the list.');
    if (col === n.color) fail('That is already your map colour.'); n.cd = n.cd || {}; const now = W.now || Date.now();
    if (n.cd.color && now < n.cd.color) fail('You can change your map colour again in ' + Math.ceil((n.cd.color - now) / 36e5) + 'h.');
    n.color = col; n.cd.color = now + 864e5; touch(W, u); return { msg: 'Map colour changed.' };
  }


  // ---------- alliances (teams) ----------
  const blocCap = b => (b.done && b.done.hq) ? BLOC.hqMax : BLOC.max;
  const blocGdp = (W, b) => (b.members || []).reduce((s, m) => s + ((W.A[m] && W.A[m].gdp) || 0), 0);
  // each project stage costs 2% of the members' combined GDP (at least $25M), paid from the alliance treasury
  const blocStageCost = (W, b) => Math.round(Math.max(25e6 * seasF(), blocGdp(W, b) * .02 * seasF()) / 1e5) * 1e5; // a fifth of the price in a fresh-start season
  const blocGoalReward = (W, b) => Math.round(Math.max(5e6, blocGdp(W, b) * .005) / 1e5) * 1e5;
  const blocScore = (W, b) => (b.members || []).filter(m => W.A[m]).reduce((s, m) => s + score(W, m), 0) + Object.keys(b.done || {}).length * 500;
  const today = t => new Date(t).toISOString().slice(0, 10);
  function blocGoalState(W, b) { const d = today(W.now); if (!b.goal || b.goal.day !== d) b.goal = { day: d, ops: 0, dec: 0, done: {} }; const m = Math.max(1, (b.members || []).length); return { ...b.goal, need: { ops: BLOC.goalOps * m, dec: BLOC.goalDec * m } }; }
  function blocGoal(W, u, k) {
    const b = blocOf(W, u); if (!b) return; const g0 = blocGoalState(W, b), g = b.goal; g[k] = (g[k] || 0) + 1; W.bch = true;
    if (!g.done[k] && g[k] >= g0.need[k]) {
      g.done[k] = W.now; const rw = blocGoalReward(W, b); b.bank = (b.bank || 0) + rw;
      for (const m of b.members) if (W.A[m]) { gainXP(W, m, 40); note(W, m, 'diplo', `🤝 Alliance goal reached: ${k === 'ops' ? 'operations' : 'decisions'}! ${money(rw)} went into the ${b.name} treasury and every member earned 40 XP.`); touch(W, m); }
      blocLog(b, `Team goal reached (${k === 'ops' ? 'operations' : 'decisions'}): ${money(rw)} added to the treasury.`, W);
    }
  }
  const blocLog = (b, x, W) => { b.log = [{ t: W.now, x }, ...(b.log || [])].slice(0, 30); };
  const cleanName = (v, min, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  function blocFlag(f) { f = f || {}; const l = FLAG_LAYOUTS.includes(f.l) ? f.l : 'h3', e = FLAG_EMBLEMS.includes(f.e) ? f.e : 'star', c = (Array.isArray(f.c) ? f.c : []).slice(0, 3).map(x => FLAG_HEX.test(x) ? String(x).toLowerCase() : FLAG_COLORS[6]); while (c.length < 3) c.push(FLAG_COLORS[10]); return { l, c, e }; }
  function blocCmd(W, u, op, c) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); const mine = blocOf(W, u);
    const isLeader = mine && mine.leader === u, needLeader = () => { if (!mine) fail('You are not in an alliance.'); if (!isLeader) fail('Only the alliance leader can do that.'); };
    const isCo = !!(mine && !isLeader && (mine.co || []).includes(u)), needStaff = () => { if (!mine) fail('You are not in an alliance.'); if (!isLeader && !isCo) fail('Only the leader or a co-leader can do that.'); };
    const nameOk = (name, skip) => { const x = cleanName(name, BLOC.nameMin, BLOC.nameMax); if (x.length < BLOC.nameMin) fail(`Alliance names need at least ${BLOC.nameMin} characters.`); if (Object.values(W.B).some(b => b !== skip && b.name.toLowerCase() === x.toLowerCase())) fail('Another alliance already uses that name.'); return x; };
    const tagOk = (tag, skip) => { const x = String(tag || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); if (x.length < 2) fail('The tag needs 2 to 4 letters or numbers.'); if (Object.values(W.B).some(b => b !== skip && b.tag === x)) fail('Another alliance already uses that tag.'); return x; };
    const peer = v => { if (!has(W.A, v)) fail('Unknown nation.'); return W.A[v]; };
    const done = msg => { W.bch = true; touch(W, u); return { msg }; };
    switch (op) {
      case 'create': {
        if (mine) fail(`You are already in ${mine.name}. Leave it first.`);
        if (rankOf(n.xp) < BLOC.rank) fail('Founding an alliance needs the rank of Mayor.');
        if (n.cash < BLOC.cost) fail(`Founding an alliance costs ${money(BLOC.cost)}.`);
        const name = nameOk(c.name), tag = tagOk(c.tag), id = 'b' + rid();
        n.cash -= BLOC.cost; W.B[id] = { id, name, tag, flag: blocFlag(c.flag), motto: cleanName(c.motto, 0, 80), leader: u, members: [u], created: W.now, bank: 0, contrib: {}, invites: {}, done: {}, proj: null, wall: [], log: [], open: false };
        n.bloc = id; blocLog(W.B[id], `${n.name} founded the alliance.`, W); news(W, u, `${n.name} founded a new alliance: ${name} [${tag}].`); gainXP(W, u, 25);
        return done(`${name} [${tag}] is founded. Invite other leaders from their nation card or the Alliance page.`);
      }
      case 'edit': {
        needLeader(); if (c.name != null) mine.name = nameOk(c.name, mine); if (c.tag != null) mine.tag = tagOk(c.tag, mine); if (c.flag) mine.flag = blocFlag(c.flag); if (c.motto != null) mine.motto = cleanName(c.motto, 0, 80); if (c.open != null) mine.open = !!c.open;
        return done('Alliance updated.');
      }
      case 'invite': {
        needStaff(); const t = peer(String(c.v)); const v = String(c.v); if (v === u) fail('You are already a member.'); if (t.ai) fail('AI nations do not join alliances.');
        if (mine.members.includes(v)) fail(`${t.name} is already a member.`); if (blocOf(W, v)) fail(`${t.name} is already in another alliance.`);
        if (mine.members.length >= blocCap(mine)) fail(`Your alliance is full (${blocCap(mine)} members).`);
        if (rogue(W, t)) fail(`${t.name} is a rogue state.`);
        mine.invites[v] = W.now; note(W, v, 'diplo', `🤝 ${n.name} invites you to join the alliance ${mine.name} [${mine.tag}]. Answer on the Diplomacy page.`); log(t, `${n.name} invited you to join ${mine.name} [${mine.tag}].`, W); touch(W, v);
        return done(`Invitation sent to ${t.name}.`);
      }
      case 'uninvite': { needStaff(); delete mine.invites[String(c.v)]; return done('Invitation withdrawn.'); }
      case 'join': {
        const b = has(W.B, String(c.id)) ? W.B[String(c.id)] : null; if (!b) fail('That alliance no longer exists.');
        if (mine) fail(`You are already in ${mine.name}. Leave it first.`);
        const inv = b.invites && b.invites[u]; if (!b.open && !(inv && W.now - inv < BLOC.inviteH * HOUR)) fail('You need an invitation to join that alliance.');
        if (b.members.length >= blocCap(b)) fail('That alliance is full.'); if (rogue(W, n)) fail('Rogue states cannot join an alliance.');
        const foe = b.members.find(m => W.A[m] && atWar(W, u, m)); if (foe) fail(`You are at war with ${W.A[foe].name}, a member. Make peace first.`);
        delete b.invites[u]; b.members.push(u); n.bloc = b.id; blocLog(b, `${n.name} joined.`, W);
        for (const m of b.members) if (m !== u && W.A[m]) { note(W, m, 'diplo', `🤝 ${n.name} joined your alliance ${b.name}.`); touch(W, m); }
        news(W, u, `${n.name} joined the alliance ${b.name} [${b.tag}].`); return done(`Welcome to ${b.name}!`);
      }
      case 'decline': { const b = has(W.B, String(c.id)) ? W.B[String(c.id)] : null; if (b && b.invites) delete b.invites[u]; return done('Invitation declined.'); }
      case 'leave': {
        if (!mine) fail('You are not in an alliance.'); blocRemove(W, mine, u, `${n.name} left the alliance.`); news(W, u, `${n.name} left the alliance ${mine.name}.`); return done(`You left ${mine.name}.`);
      }
      case 'kick': { needStaff(); const v = String(c.v); if (v === u || !mine.members.includes(v)) fail('Not a member.'); if (isCo && (v === mine.leader || (mine.co || []).includes(v))) fail('Co-leaders cannot remove the leader or another co-leader.'); const t = W.A[v]; blocRemove(W, mine, v, `${t ? t.name : 'A nation'} was removed by ${isCo ? 'co-leader ' + n.name : 'the leader'}.`); if (t) { note(W, v, 'diplo', `You were removed from the alliance ${mine.name}.`); touch(W, v); } return done('Member removed.'); }
      case 'lead': { needLeader(); const v = String(c.v); if (!mine.members.includes(v) || v === u) fail('Choose another member.'); mine.leader = v; mine.co = (mine.co || []).filter(m => m !== v); if (mine.co.length < BLOC.coMax) mine.co.push(u); blocLog(mine, `${W.A[v].name} is the new leader.`, W); note(W, v, 'diplo', `You are now the leader of ${mine.name}.`); touch(W, v); return done(`${W.A[v].name} now leads the alliance.`); }
      case 'colead': {
        needLeader(); const v = String(c.v); if (!mine.members.includes(v) || v === u || !W.A[v]) fail('Choose another member.'); const co = mine.co = (mine.co || []).filter(m => mine.members.includes(m));
        if (c.on === false || c.on === 0 || c.on === 'false') { if (!co.includes(v)) fail(`${W.A[v].name} is not a co-leader.`); mine.co = co.filter(m => m !== v); blocLog(mine, `${W.A[v].name} is no longer a co-leader.`, W); note(W, v, 'diplo', `You are no longer a co-leader of ${mine.name}.`); touch(W, v); return done(`${W.A[v].name} is no longer a co-leader.`); }
        if (co.includes(v)) fail(`${W.A[v].name} is already a co-leader.`); if (co.length >= BLOC.coMax) fail(`An alliance can have ${BLOC.coMax} co-leaders. Remove one first.`);
        co.push(v); blocLog(mine, `${W.A[v].name} is now a co-leader.`, W); note(W, v, 'diplo', `⭐ ${n.name} made you a co-leader of ${mine.name}. You can now send treasury money, start projects, invite and remove members.`); touch(W, v);
        return done(`${W.A[v].name} is now a co-leader.`);
      }
      case 'disband': { needLeader(); for (const m of [...mine.members]) if (W.A[m]) { W.A[m].bloc = null; touch(W, m); if (m !== u) note(W, m, 'diplo', `The alliance ${mine.name} was disbanded.`); } if (mine.bank > 0) n.cash += mine.bank; news(W, u, `The alliance ${mine.name} has been disbanded.`); delete W.B[mine.id]; return done(`${mine.name} was disbanded${mine.bank > 0 ? `; ${money(mine.bank)} from the treasury went to you` : ''}.`); }
      case 'give': {
        if (!mine) fail('You are not in an alliance.'); const amt = Math.floor(Number(c.amt)); if (!(amt >= 1e5)) fail('Deposit at least $100,000.'); if (amt > n.cash) fail('You do not have that much money.');
        n.cash -= amt; mine.bank = (mine.bank || 0) + amt; mine.contrib[u] = (mine.contrib[u] || 0) + amt; blocLog(mine, `${n.name} deposited ${moneyS(amt)}.`, W); gainXP(W, u, Math.min(30, Math.round(amt / 1e7) + 2));
        return done(`${moneyS(amt)} deposited into the ${mine.name} treasury.`);
      }
      case 'grant': {
        needStaff(); const v = String(c.v); if (!mine.members.includes(v) || !W.A[v]) fail('Choose a member.'); const amt = Math.floor(Number(c.amt)); if (!(amt >= 1e5)) fail('Send at least $100,000.'); if (amt > (mine.bank || 0)) fail('The treasury does not hold that much.');
        if (isCo) { const cs = mine.coSent = mine.coSent || {}; const L = (cs[u] || []).filter(x => W.now - x[0] < 24 * HOUR); const sent = L.reduce((a, x) => a + x[1], 0), cap = Math.floor(((mine.bank || 0) + sent) * BLOC.coGrant);
          if (sent + amt > cap) fail(`Co-leaders can send up to ${Math.round(BLOC.coGrant * 100)}% of the treasury a day: ${moneyS(Math.max(0, cap - sent))} left today. The leader has no limit.`); L.push([W.now, amt]); cs[u] = L;
          if (W.A[mine.leader] && mine.leader !== v) note(W, mine.leader, 'diplo', `Co-leader ${n.name} sent ${moneyS(amt)} from the ${mine.name} treasury to ${W.A[v].name}.`); }
        mine.bank -= amt; W.A[v].cash += amt; blocLog(mine, `${isCo ? 'Co-leader ' + n.name : 'The leader'} sent ${moneyS(amt)} to ${W.A[v].name}.`, W); if (v !== u) note(W, v, 'diplo', `${mine.name} sent you ${moneyS(amt)} from the alliance treasury.`); touch(W, v);
        return done(`${moneyS(amt)} sent to ${W.A[v].name}.`);
      }
      case 'proj': {
        if (!mine) fail('You are not in an alliance.'); const k = String(c.k); if (!has(BPROJ, k)) fail('Unknown project.'); const P_ = BPROJ[k];
        if (mine.done[k]) fail(`Your alliance already completed the ${P_.n}.`);
        if (mine.proj && mine.proj.k !== k) fail(`Your alliance is building the ${BPROJ[mine.proj.k].n}. Finish it first.`);
        if (!mine.proj && !isLeader && !isCo) fail('Only the leader or a co-leader can choose a new project. Any member can then build its stages.');
        if (!mine.proj && P_.req && !mine.done[P_.req]) fail(`The ${P_.n} builds on the ${BPROJ[P_.req].n}. Complete that first.`);
        if (mine.proj && mine.proj.next > W.now) fail(`Stage ${mine.proj.stage} is still being built: next stage in ${fmtT(mine.proj.next - W.now)}.`);
        const cost = blocStageCost(W, mine); if ((mine.bank || 0) < cost) fail(`Each stage costs ${moneyS(cost)} from the alliance treasury (it holds ${moneyS(mine.bank || 0)}).`);
        mine.bank -= cost; const pr = mine.proj || (mine.proj = { k, stage: 0 }); pr.stage++; pr.next = W.now + tq(W, BLOC.stageH * HOUR); gainXP(W, u, 20);
        if (pr.stage >= P_.stages) { mine.done[k] = W.now; mine.proj = null; blocLog(mine, `${P_.n} completed! ${P_.d}`, W); news(W, u, `The alliance ${mine.name} completed the ${P_.n}.`); for (const m of mine.members) if (W.A[m]) { note(W, m, 'diplo', `🏛 Your alliance completed the ${P_.n}: ${P_.d}`); touch(W, m); } return done(`${P_.n} completed!`); }
        blocLog(mine, `${n.name} built stage ${pr.stage} of ${P_.stages} of the ${P_.n} (${moneyS(cost)}).`, W); return done(`Stage ${pr.stage} of ${P_.stages} built. Next stage in ${BLOC.stageH} hours.`);
      }
      case 'post': {
        if (!mine) fail('You are not in an alliance.'); const x = cleanName(c.text, 1, 1000); if (!x) fail('Write a message first.');
        if ((mine.wall || []).filter(w => w.u === u && W.now - w.t < 20e3).length >= 6) fail('Slow down a little.');
        mine.wall = [{ t: W.now, u, x }, ...(mine.wall || [])].slice(0, BLOC.wall); return done('Posted.');
      }
      default: fail('Unknown alliance action.');
    }
  }
  function blocRemove(W, b, v, why) {
    b.members = b.members.filter(m => m !== v); b.co = (b.co || []).filter(m => m !== v && b.members.includes(m)); if (b.coSent) delete b.coSent[v]; if (W.A[v]) { W.A[v].bloc = null; touch(W, v); } blocLog(b, why, W);
    if (!b.members.length) { delete W.B[b.id]; return; }
    if (b.leader === v) { const live = b.members.filter(m => W.A[m]), byScore = (x, y) => score(W, y) - score(W, x); const nxt = b.co.filter(m => W.A[m]).sort(byScore)[0] || live.sort(byScore)[0] || b.members[0]; b.co = b.co.filter(m => m !== nxt); b.leader = nxt; blocLog(b, `${W.A[nxt] ? W.A[nxt].name : 'A member'} is the new leader.`, W); if (W.A[nxt]) note(W, nxt, 'diplo', `You are now the leader of ${b.name}.`); }
    W.bch = true;
  }
  // keep alliances consistent with the world: fallen nations leave, stale invitations expire, nations point at their real alliance
  function blocTick(W) {
    for (const b of Object.values(W.B)) {
      for (const m of [...b.members]) if (!W.A[m]) blocRemove(W, b, m, 'A member nation has fallen and left the alliance.');
      if (!W.B[b.id]) continue;
      for (const [v, t] of Object.entries(b.invites || {})) if (W.now - t > BLOC.inviteH * HOUR || !W.A[v]) { delete b.invites[v]; W.bch = true; }
      for (const m of b.members) if (W.A[m] && W.A[m].bloc !== b.id) { W.A[m].bloc = b.id; touch(W, m); }
      if (b.co && b.co.some(m => !b.members.includes(m) || m === b.leader)) { b.co = b.co.filter(m => b.members.includes(m) && m !== b.leader); W.bch = true; }
      blocGoalState(W, b);
    }
    for (const [u, n] of Object.entries(W.A)) if (n.bloc && !blocOf(W, u)) { n.bloc = null; touch(W, u); }
  }





  // ---------- decommissioning nuclear weapons ----------
  function decommission(W, u) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!n.nuke) fail('You have no nuclear weapons to decommission.');
    const hadWar = !!n.warhead, back = Math.round((n.nukePaid || 150e6) * DISARM.refund);
    n.nuke = 0; n.warhead = null; n.whStock = 0; n.iaeaAt = 0; n.nukeBan = W.now + tq(W, DISARM.banD * 864e5); n.cash += back;
    n.approval = clamp(n.approval + DISARM.ap + (hadWar ? DISARM.warheadAp : 0), 0, 100); n.stability = clamp(n.stability + DISARM.st, 0, 100); n.aggr = Math.max(0, (n.aggr || 0) - DISARM.aggr);
    W._src = 'disarm'; applyEff(W, u, { boost: { ...DISARM.boost } }); W._src = ''; gainXP(W, u, DISARM.xp); achGrant(W, u, 'peacemaker');
    for (const [v, x] of Object.entries(W.A)) if (v !== u) { x.approval = clamp(x.approval + DISARM.worldAp, 0, 100); touch(W, v); }
    news(W, u, `☮ ${n.name} has decommissioned its nuclear ${hadWar ? 'arsenal, including an armed warhead' : 'deterrent'}. The world breathes a little easier.`);
    log(n, `Nuclear weapons decommissioned. Materials sold for ${money(back)}; no more upkeep or inspection fees.`, W); touch(W, u);
    return { msg: `☮ Your nuclear ${hadWar ? 'arsenal has' : 'deterrent has'} been decommissioned. Approval +${DISARM.ap + (hadWar ? DISARM.warheadAp : 0)}, stability +${DISARM.st}, aggression −${DISARM.aggr}, and the world's praise adds +${DISARM.boost.ap} approval and +${DISARM.boost.st} stability for ${DISARM.boost.h} hours. ${money(back)} recovered from the materials. No more upkeep or inspection fees. You can't start a new program for ${DISARM.banD} days.` };
  }
  // ---------- nuclear accidents ----------
  function nukeAccident(W, u, rng) {
    const n = W.A[u]; if (!n) return null; const hs = hexesOf(W, u), pool = hs.filter(h => h != n.cap), h = (pool.length ? pool : hs)[Math.floor(rng() * (pool.length ? pool : hs).length)]; if (h == null) return null;
    const lost = Math.round(n.pop * NUKEACC.pop), clean = Math.round(Math.max(5e6, (n.gdp || 0) * NUKEACC.cashPct) / 1e5) * 1e5;
    n.pop -= lost; n.res.food = Math.round((n.res.food || 0) * (1 - NUKEACC.food)); n.res.steel = Math.round((n.res.steel || 0) * (1 - NUKEACC.steel)); n.res.goods = Math.round((n.res.goods || 0) * (1 - NUKEACC.goods)); n.res.oil = Math.round((n.res.oil || 0) * (1 - NUKEACC.oil));
    const paid = Math.max(0, Math.min(clean, n.cash || 0)); n.cash -= paid; if (clean > paid) n.debt = (n.debt || 0) + (clean - paid);
    n.stability = clamp(n.stability - NUKEACC.st, 0, 100); n.approval = clamp(n.approval - NUKEACC.ap, 0, 100); n.health = clamp((n.health == null ? 50 : n.health) - NUKEACC.health, 0, 100);
    n.rad = { h, t: W.now, until: W.now + tq(W, NUKEACC.h * HOUR), acc: true }; n.nukeAcc = W.now;
    note(W, u, 'war', `☢ NUCLEAR ACCIDENT at ${pname(h)}! A reactor failure has released radiation: ${num(lost)} people lost, crops contaminated (food output −30% for ${NUKEACC.h} hours), stockpiles spent on the clean-up and ${money(clean)} in clean-up costs. Stability −${NUKEACC.st}, approval −${NUKEACC.ap}.`);
    log(n, `Nuclear accident at ${pname(h)}: ${num(lost)} people lost, ${money(clean)} spent on the clean-up.`, W);
    news(W, u, `☢ Nuclear accident in ${n.name}: a reactor failure at ${pname(h)} has released radiation.`); touch(W, u);
    return { h, place: pname(h), name: n.name, lost, clean };
  }
  // ---------- moving the capital ----------
  const capMoveCost = (W, u) => { const n = W.A[u]; return { cash: Math.round((Math.max(CAPMOVE.min, pxGdp(n) * CAPMOVE.gdpPct) + (n.dome ? LISTED.dome * CAPMOVE.domeX : 0)) / 1e6) * 1e6, steel: CAPMOVE.steel, goods: CAPMOVE.goods, oil: CAPMOVE.oil }; };
  function canMoveCap(W, u, h) {
    const n = W.A[u]; if (!n) return 'Found a nation first.'; h = Number(h); if (!Number.isInteger(h) || !P[h]) return 'Unknown province.';
    if (h == n.cap) return 'This is already your capital.'; if (owner(W, h) !== u) return 'You can only move your capital to one of your own provinces.';
    if (rankOf(n.xp) < CAPMOVE.rank) return 'Moving the capital needs the rank of Mayor.';
    const wait = (n.capMoved || 0) + CAPMOVE.cdH * HOUR - W.now; if (wait > 0) return `You moved your capital recently. You can move it again in ${fmtT(wait)}.`;
    if (hexAge(W, h) * 24 < CAPMOVE.holdH) return `You must hold ${pname(h)} for at least ${CAPMOVE.holdH} hours first.`;
    if (n.unrest && (n.unrest[h] || 0) > W.now) return `Separatists are active in ${pname(h)}.`;
    if ((W.DIS || []).some(x => x.h == h && x.until > W.now)) return `${pname(h)} is a disaster zone.`;
    const c = capMoveCost(W, u); if (n.cash < c.cash || (n.res.steel || 0) < c.steel || (n.res.goods || 0) < c.goods || (n.res.oil || 0) < c.oil) return `Moving the capital costs ${money(c.cash)}, ${num(c.steel)} steel, ${num(c.goods)} goods and ${num(c.oil)} oil.`;
    return '';
  }
  function moveCap(W, u, h, newName) {
    const why = canMoveCap(W, u, h); if (why) fail(why); h = Number(h); const n = W.A[u], c = capMoveCost(W, u), old = n.cap;
    // a new capital, a new era: the nation may take a new name at the same time
    let rename = null; if (typeof newName === 'string' && newName.trim() && newName.trim().replace(/\s+/g, ' ') !== n.name) { const nm = newName.trim().replace(/\s+/g, ' ');
      if (nm.length < 2 || nm.length > 28 || !/^[\p{L}\p{N} .,'&()-]+$/u.test(nm)) fail('Choose a name of 2–28 letters, numbers and basic punctuation.');
      if (Object.entries(W.A).some(([v, x]) => v !== u && x.name.toLowerCase() === nm.toLowerCase())) fail('That name is already in use.'); rename = nm; }
    n.cash -= c.cash; n.res.steel -= c.steel; n.res.goods -= c.goods; n.res.oil -= c.oil;
    n.hexes[old] = n.hexes[old] || n.created; n.hexes[h] = n.hexes[h] || W.now; n.cap = h; n.capMoved = W.now; if (n.conq) delete n.conq[h]; /* the government moving in ends any unrest from conquest */
    n.stability = clamp(n.stability - CAPMOVE.st, 0, 100); n.approval = clamp(n.approval - CAPMOVE.ap, 0, 100); n.morale = clamp((n.morale == null ? 70 : n.morale) - CAPMOVE.morale, 0, 100);
    W._src = 'capital'; applyEff(W, u, { boost: { ...CAPMOVE.weak, h: CAPMOVE.weakH } }); W._src = ''; // the government is in disarray for a day
    const domeMsg = n.dome ? ' Your Golden Dome was left behind and dismantled: build a new one around the new capital.' : '';
    if (n.dome) n.dome = null;
    /* Dec 7: an outpost on the new capital's province is folded into the capital (the capital is already a full base), freeing the outpost slot */
    const outMsg = n.outposts && n.outposts[h] ? ' The outpost there became part of the capital, so its slot is free for a new outpost.' : ''; if (outMsg) { const o = { ...n.outposts }; delete o[h]; n.outposts = o; if (n.opl) { const l = { ...n.opl }; delete l[h]; n.opl = l; } }
    W.OWN = computeOwn(W.A); W.selHex = h; const oldName = n.name; if (rename) n.name = rename;
    news(W, u, rename ? `${oldName} has moved its capital to ${pname(h)} and renamed itself ${rename}.` : `${n.name} has moved its capital from ${pname(old)} to ${pname(h)}.`);
    log(n, `The capital moved from ${pname(old)} to ${pname(h)} at a cost of ${money(c.cash)}.${domeMsg}${outMsg}`, W); touch(W, u);
    return { msg: `${rename ? `Welcome to ${rename}! ` : ''}${pname(h)} is your new capital. It cost ${moneyS(c.cash)} and materials; stability −${CAPMOVE.st}, approval −${CAPMOVE.ap}, morale −${CAPMOVE.morale}. For ${CAPMOVE.weakH} hours while the government settles in: −20% tax revenue, −15% defense everywhere and −5% GDP. The new capital's defenses are still going up (full capital bonus in ${CAPMOVE.fortH} hours).${domeMsg}${outMsg}` };
  }
  // ---------- trade routes: breaking an old one hurts ----------
  function breakRoute(W, u, v, how) {
    if (!pact(W, u, v, 'trade') && !(how === 'war' && pact(W, u, v, 'ally'))) return; const days = (W.now - routeStart(W, u, v)) / 864e5; if (days < 1) return;
    const me = W.A[u], them = W.A[v], fine = Math.round(Math.min(.05, .01 * days) * Math.max(0, me.cash || 0)); me.cash -= fine; them.cash += fine;
    me.approval = clamp(me.approval - 3, 0, 100); me.stability = clamp(me.stability - 3, 0, 100);
    log(me, `Breaking your ${Math.floor(days)}-day trade route with ${them.name} cost ${money(fine)} in compensation, 3 approval and 3 stability.`, W);
    log(them, `${me.name} broke your ${Math.floor(days)}-day trade route and paid you ${money(fine)} in compensation.`, W); note(W, v, 'diplo', `${me.name} broke your trade route and paid ${money(fine)} in compensation.`); touch(W, v);
  }
  // ---------- province development ----------
  function develop(W, u, h) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); h = Number(h); if (!Number.isInteger(h) || !P[h]) fail('Unknown province.');
    if (owner(W, h) !== u) fail('You can only develop your own provinces.');
    const lvl = devLvl(n, h) + 1; if (lvl > DEV.max) fail(`${pname(h)} is already a metropolis.`);
    if (lvl === 3 && rankOf(n.xp) < 2) fail('Building a city needs the rank of Mayor.'); if (lvl === 4 && rankOf(n.xp) < 3) fail('Building a metropolis needs the rank of Governor.');
    if ((W.DIS || []).some(x => x.h == h && x.until > W.now)) fail(`${pname(h)} is a disaster zone. Rebuild once it recovers.`);
    if (left(W, n, 'dev')) fail(`Your construction crews are busy: ${fmtT(left(W, n, 'dev'))}.`);
    const c = devCost(W, u, lvl); if (n.cash < c.cash || (n.res.steel || 0) < c.steel || (n.res.goods || 0) < c.goods) fail(`Developing to ${DEV.names[lvl]} costs ${money(c.cash)}${c.steel ? `, ${num(c.steel)} steel` : ''}${c.goods ? `, ${num(c.goods)} goods` : ''}.`);
    n.cash -= c.cash; n.res.steel -= c.steel; n.res.goods -= c.goods; n.dev = n.dev || {}; n.dev[h] = lvl; n.cd.dev = W.now + tq(W, DEV.cdMin * MIN * W.cfg.cd * ((n.crew || 0) > W.now ? .5 : 1)); gainXP(W, u, 8 * lvl);
    log(n, `${pname(h)} was developed into ${DEV.names[lvl] === 'Industry' ? 'an industrial region' : DEV.names[lvl] === 'Farms' ? 'farmland' : 'a ' + DEV.names[lvl].toLowerCase()} (${money(c.cash)}).`, W);
    if (lvl === 4) news(W, u, `${pname(h)} in ${n.name} has grown into a metropolis.`);
    touch(W, u); W.selHex = h; return { msg: `${pname(h)} is now ${DEV.names[lvl] === 'Farms' ? 'farmland' : DEV.names[lvl] === 'Industry' ? 'an industrial region' : 'a ' + DEV.names[lvl].toLowerCase()}: +${Math.round(DEV.prod * 100)}% output, more people and +${num(DEV.score)} score.` };
  }
  // Dec 7: inactive land fade: the province goes back to unclaimed (no new nation is made), with everything built on it
  function idleDrop(W, u, h) { const n = W.A[u]; if (!n || h == n.cap || !n.hexes || !n.hexes[h]) return false;
    delete n.hexes[h]; for (const k of ['conq', 'unrest', 'dev', 'spec', 'outposts', 'zone']) if (n[k] && n[k][h] != null) delete n[k][h]; W.OWN = computeOwn(W.A); touch(W, u); return true; }
  // Dec 8: UNUSED LAND FADES. In a nation holding more than BARE.minP provinces, a province left at development level 0 for BARE.days days drifts back to unclaimed land,
  // oldest first, at most BARE.pct of those provinces a day (at least 1). Capital, outposts and legacy pieces never fade; nations on vacation are left alone.
  // n.bare[h] = when the province was first seen undeveloped. Returns { warn: count about to fade, gone: [names] } for the server to tell the player.
  const BARE = { days: 5, warnD: 4, minP: 30, pct: .1 };
  function bareFade(W, u, now, start) { /* start (owner, Dec 8): on the first run after launch, land that is already undeveloped counts as 4 days in, so players get one day's warning and fading starts tomorrow */ const n = W.A[u], out = { warn: 0, gone: [] }; if (!n || n.ai || (n.vac || 0) > now) return out; const D = 864e5, held = hexesOf(W, u), bare = { ...(n.bare || {}) }; let ch = false;
    const big = landCount(W, u) > BARE.minP, elig = [];
    for (const k of Object.keys(bare)) { const h = +k; if (owner(W, h) !== u || devLvl(n, h) > 0) { delete bare[k]; ch = true; } }
    if (big) for (const h of held) { if (h == n.cap || devLvl(n, h) > 0 || legacy(n, h) || (n.outposts && n.outposts[h])) continue; if (!bare[h]) { bare[h] = start ? now - BARE.warnD * D : now; ch = true; if (start) out.warn++; } else if (now - bare[h] >= BARE.days * D) elig.push(h); else if (now - bare[h] >= BARE.warnD * D) out.warn++; }
    else if (Object.keys(bare).length) { for (const k of Object.keys(bare)) delete bare[k]; ch = true; }
    if (elig.length) { const day = Math.floor(now / D), bd = n.bareDay && n.bareDay.d === day ? n.bareDay : { d: day, k: 0 }, cap = Math.max(1, Math.ceil(elig.length * BARE.pct)), per = Math.max(1, Math.ceil(cap / 48));
      elig.sort((a, b) => bare[a] - bare[b]); let k = 0; for (const h of elig) { if (bd.k >= cap || k >= per) break; if (idleDrop(W, u, h)) { delete bare[h]; bd.k++; k++; out.gone.push(pname(h)); ch = true; } } n.bareDay = bd; }
    if (ch) { n.bare = bare; touch(W, u); } return out; }
  const bareInfo = (W, u, now) => { const n = W.A[u]; if (!n || !n.bare || landCount(W, u) <= BARE.minP) return { soon: 0, fading: 0 }; let soon = 0, fading = 0; for (const [k, t] of Object.entries(n.bare)) { if (owner(W, +k) !== u || devLvl(n, +k) > 0) continue; const a = (now - t) / 864e5; if (a >= BARE.days) fading++; else if (a >= BARE.warnD) soon++; } return { soon, fading }; };
  // ---------- rebellions: provinces breaking away ----------
  function breakAway(W, u, h, why, free) {
    const n = W.A[u]; if (!n || h == n.cap || owner(W, h) !== u) return false; const l = devLvl(n, h);
    delete n.hexes[h]; if (n.conq) delete n.conq[h]; if (n.unrest) delete n.unrest[h]; if (n.dev) delete n.dev[h]; W.OWN = computeOwn(W.A);
    if (!free) n.stability = clamp(n.stability - 3, 0, 100); (W.breakaways = W.breakaways || []).push({ from: u, h, dev: l, fromName: n.name, free: !!free });
    note(W, u, 'attack', free ? `${pname(h)} broke away because your empire is over its administration capacity. Build Administrative offices, rank up or release land to stop it.` : `⚠ ${pname(h)} has declared independence! Raise stability and garrison your provinces to keep the rest.`);
    news(W, u, `${pname(h)} ${(why || 'declared independence from {n}').replace('{n}', n.name)}.`); touch(W, u); return true;
  }
  // an empire above its province limit: upkeep and unrest every tick; after the warning period its farthest extra provinces rebel and go free
  function overTick(W, u, rng) {
    const n = W.A[u]; if (!n || (n.ai && n.ai.boss)) return false; if (n.overSince) { delete n.overSince; touch(W, u); } // from the old hard limit
    if (overPaused(W)) { if (n.admSince) { delete n.admSince; touch(W, u); } return false; } // penalties paused: the warning clock starts fresh afterwards
    const a = adminState(W, u);
    if (!a.over) { if (n.admSince) { delete n.admSince; touch(W, u); } return false; }
    n.cash -= a.cost; if (n.stability > ADMIN.over.stFloor) n.stability = clamp(n.stability - a.st, ADMIN.over.stFloor, 100); let ch = true;
    if (!a.severe) { if (n.admSince) delete n.admSince; return ch; }
    if (!n.admSince) { n.admSince = W.now; note(W, u, 'attack', `⚠ Your empire is badly over its administration capacity (${a.used} of ${a.cap}). Output is down ${Math.round((1 - a.prodF) * 100)}%, and in ${ADMIN.over.graceH} hours your farthest colonies will start to break away and become free land. Build Administrative offices, rank up, release land, or wait for colonies to become core land.`); return ch; }
    if (W.now - n.admSince >= ADMIN.over.graceH * HOUR && rng() < Math.min(ADMIN.over.pMax, ADMIN.over.p * a.over)) {
      const held = hexesOf(W, u).filter(h => h != n.cap && !(n.outposts && n.outposts[h])), colonies = held.filter(h => (W.now - W.OWN[h].ts) / 864e5 < coreDays(W, u)), pool = colonies.length ? colonies : held;
      const far = pool.sort((x, y) => kmBetween(y, n.cap) - kmBetween(x, n.cap))[0]; if (far != null) breakAway(W, u, far, 'broke away from {n}, whose empire was overstretched, and is now free land', true);
    }
    return ch;
  }
  // Administrative offices: +4 administration capacity per level (up to 5)
  function buildOffice(W, u) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); const O = ADMIN.office; if ((n.office || 0) >= O.max) fail('Your administration is fully built.');
    if (left(W, n, 'office')) fail(`Builders are still at work: ${fmtT(left(W, n, 'office'))}.`); const c = officeCost(n, W);
    if (n.cash < c.cash || (n.res.steel || 0) < c.steel || (n.res.goods || 0) < c.goods) fail(`Administrative offices level ${(n.office || 0) + 1} cost ${money(c.cash)}, ${num(c.steel)} steel and ${num(c.goods)} goods.`);
    n.cash -= c.cash; n.res.steel -= c.steel; n.res.goods -= c.goods; n.office = (n.office || 0) + 1; n.cd.office = W.now + tq(W, O.cdH * HOUR); gainXP(W, u, 20);
    log(n, `Administrative offices expanded to level ${n.office}: administration capacity +${O.cap}.`, W); touch(W, u); return { msg: `Administrative offices level ${n.office}: +${O.cap} administration capacity (now ${adminCap(n)}).` };
  }
  // season counters: battles won and relief sent while a season is running
  // a season win only counts against a real opponent (at least half your military power) and at most 3 times per target per day, so tiny nations and friends can't be farmed
  const seasonWin = (W, u, v) => { const me = W.A[u], d = W.A[v]; if (!me || !d) return; if (power(W, v) < power(W, u) * .5) return; const day = Math.floor(W.now / 864e5); me.ssw = me.ssw && me.ssw.day === day ? me.ssw : { day, t: {} }; if ((me.ssw.t[v] || 0) >= 3) return; me.ssw.t[v] = (me.ssw.t[v] || 0) + 1; if (!d.ai) { me.tally = me.tally || {}; me.tally.pwins = (me.tally.pwins || 0) + 1; } /* wins against real players, for the fair score (same anti-farming rules) */ if (W.cfg && W.cfg.season) seasonBump(W, me, 'wins'); };
  const seasonBump = (W, n, k, v = 1) => { const id = W.cfg && W.cfg.season; if (!id || !n) return; if (!n.ss || n.ss.id !== id) n.ss = { id, wins: 0, relief: 0 }; n.ss[k] = (n.ss[k] || 0) + v; };
  // vassals
  const vassalsOf = (W, u) => Object.keys(W.A).filter(k => W.A[k].overlord === u);
  function endWar(W, a, b) { const t = W.now + tq(W, 1); setRel(W.A[a], b, 'peace', t); setRel(W.A[b], a, 'peace', t); }
  function independence(W, u) {
    const n = W.A[u]; if (!n || !n.overlord) fail('You are not a vassal.'); const o = W.A[n.overlord];
    if (!o) { delete n.overlord; delete n.vassalT; touch(W, u); return { msg: 'Your overlord is gone: you are free.' }; }
    const lf = (n.vassalT || 0) + VASSAL.freeH * HOUR - W.now; if (lf > 0) fail(`You can declare independence in ${fmtT(lf)}.`);
    const ov = n.overlord; delete n.overlord; delete n.vassalT; setRel(n, ov, 'war', W.now); setRel(o, u, 'war', W.now); n.rel[ov].fair = 1; n.rel[ov].def = 1;
    log(n, `You declared independence from ${o.name}. They will surely fight to keep you.`, W); note(W, ov, 'war', `⚔ Your vassal ${n.name} has declared independence! You are now at war with it.`); news(W, u, `${n.name} has declared independence from ${o.name}. War has broken out.`); touch(W, u, ov);
    return { msg: `You are independent of ${o.name}, and at war with it.` };
  }
  function freeVassal(W, u, v) { const n = W.A[v]; if (!n || n.overlord !== u) fail('That nation is not your vassal.'); delete n.overlord; delete n.vassalT; log(n, `${W.A[u].name} has released you from vassalage. You are free.`, W); note(W, v, 'diplo', `${W.A[u].name} released you. You are no longer a vassal.`); news(W, u, `${W.A[u].name} released ${n.name} from vassalage.`); touch(W, u, v); return { msg: `${n.name} is free.` }; }
  // tribute: half a tax collection and 10% of production every tick

  // COMEBACK SUPPORT: a player who loses more than half their land within a day (not by releasing it) gets help to rebuild
  const COMEBACK = { off: true, min: 6, frac: .5, gapH: 72, shieldH: 24, cash: 5e7, perProv: 1.5e7, cashMax: 1e9, troopsF: .3 }; // retired: off stops it entirely
  const shieldOn = (W, n) => !!(n && n.shield && n.shield > W.now);
  const dropShield = n => { if (n && n.shield) delete n.shield; };
  function comebackTick(W, u) {
    if (COMEBACK.off) return false;
    const n = W.A[u]; if (!n || n.ai) return false; const cnt = hexesOf(W, u).length; let lh = (n.lh || []).filter(x => W.now - x[0] <= 25 * HOUR);
    if (!lh.length || W.now - lh[lh.length - 1][0] >= HOUR) lh.push([W.now, cnt]); n.lh = lh;
    const peak = Math.max(...lh.filter(x => W.now - x[0] <= 24 * HOUR).map(x => x[1]), cnt);
    if (peak < COMEBACK.min || cnt > peak * COMEBACK.frac || W.now - ((n.cbk && n.cbk.t) || 0) < COMEBACK.gapH * HOUR) return false;
    const lost = peak - cnt, cash = Math.min(COMEBACK.cashMax, COMEBACK.cash + lost * COMEBACK.perProv), room = Math.max(0, troopCap(n) - (n.troops || 0)), tr = Math.min(room, Math.round(troopCap(n) * COMEBACK.troopsF));
    n.cash += cash; n.troops = (n.troops || 0) + tr; n.stability = clamp((n.stability || 0) + 15, 0, 100); n.approval = clamp((n.approval || 0) + 10, 0, 100); n.shield = W.now + tq(W, COMEBACK.shieldH * HOUR);
    n.cbk = { t: W.now, cash, troops: tr, lost, until: n.shield }; n.lh = [[W.now, cnt]];
    note(W, u, 'war', `🛡 Comeback support: you lost ${lost} provinces in a day, so allies sent ${moneyS(cash)} and ${num(tr)} troops, and the world placed you under protection for ${COMEBACK.shieldH} hours. Attacking anyone ends the protection early.`);
    log(n, `Comeback support arrived: ${money(cash)}, ${num(tr)} troops, +15 stability, +10 approval, and ${COMEBACK.shieldH} hours of protection.`, W); news(W, u, `🛡 ${n.name} is rebuilding under international protection.`); touch(W, u); return true;
  }
  // Rapid redeployment: now and then a stroke of luck clears a player's attack timers
  const RUSH = { p: .016, gapH: 12, maxHv: 12, why: [
    ['🎖', 'A defecting enemy general', 'handed your staff their entire supply schedule. Every unit is rearmed and ready to strike again.'],
    ['🚄', 'Overnight rail miracle', 'Your engineers finished an experimental military railway ahead of schedule, and your armies redeployed in record time.'],
    ['📦', 'The forgotten depot', 'A legendary quartermaster stumbled on a sealed ammunition depot from a past war. The whole army is resupplied.'],
    ['📣', 'A speech for the ages', 'Your address to the troops went viral across the nation. Morale is sky-high and every unit is back on the line.'],
    ['🌒', 'Solar storm', 'A solar storm blinded every spy satellite on Earth, and your commanders used the darkness to regroup unseen.'],
    ['🛩', 'Midnight convoy', 'Friendly smugglers slipped a convoy of fuel, missiles and spare parts across the border overnight.'],
    ['🕵', 'Intercepted orders', 'Your spy chief decoded the enemy’s orders, and your generals rushed every unit back to the front before the window closed.'],
    ['🤖', 'Logistics breakthrough', 'Your scientists automated the supply chain with self-driving trucks and drones. Resupply took minutes, not hours.'],
    ['⚙', 'Factory overdrive', 'Your arms factories ran three shifts straight to replace every missile and shell you fired.'] ] };
  function rushTick(W, u, rng) {
    const n = W.A[u]; if (!n || n.ai || W.now - ((n.rush && n.rush.t) || 0) < RUSH.gapH * HOUR) return false; const cd = n.cd || {}, live = k => (cd[k] || 0) > W.now;
    const keys = ['attack', 'strike', 'covert'].filter(live), hv = Object.keys(HEAVY).filter(k => HEAVY[k].cdH <= RUSH.maxHv && live('hv_' + k)), reg = (n.regroup || 0) > W.now;
    if (!keys.length && !hv.length && !reg) return false; if ((rng || Math.random)() >= RUSH.p) return false;
    for (const k of keys) delete cd[k]; for (const k of hv) delete cd['hv_' + k]; if (reg) n.regroup = 0;
    const w = RUSH.why[Math.floor((rng || Math.random)() * RUSH.why.length)], what = [reg && 'army regrouping', keys.includes('attack') && 'attacks', keys.includes('strike') && 'air & missile strikes', keys.includes('covert') && 'spy operations', ...hv.map(k => HEAVY[k].n.toLowerCase() + 's')].filter(Boolean);
    n.rush = { t: W.now, ic: w[0], title: w[1], why: w[2], what };
    note(W, u, 'war', `${w[0]} Rapid redeployment! ${w[1]}: ${w[2]} Timers cleared: ${what.join(', ')}.`); touch(W, u); return true;
  }
  function tributeTick(W, u) { const n = W.A[u]; if (!n || !n.overlord) return false; const o = W.A[n.overlord]; if (!o) { delete n.overlord; delete n.vassalT; return true; }
    const cash = Math.max(0, Math.round(taxIncome(W, u) * VASSAL.tax)); finSync(W, o); n.cash -= cash; o.cash += cash; finSync(W, o, 'tribute'); finSync(W, n, 'tribute'); const p = production(W, u); for (const r in p) { const x = Math.min(Math.floor(Math.max(0, p[r]) * VASSAL.res), Math.floor(Math.max(0, n.res[r] || 0))); if (x > 0) { n.res[r] -= x; o.res[r] = (o.res[r] || 0) + x; } }
    o.tribute = (o.tribute || 0) + cash; touch(W, n.overlord); return true; }
  // far-flung provinces (over 3,000 km from the capital) slip away now and then, more often when stability is low
  // war and aggression stir up the provinces: +25% per war (up to 3) and up to +100% at 100 aggression, so a warmonger's far-flung land rebels far more often
  const unrestF = (W, u) => { const n = W.A[u]; if (!n || n.ai) return 1; return 1 + Math.min(3, wars(W, u).filter(v => !(W.A[v] && W.A[v].ai && W.A[v].ai.boss)).length) * .25 + Math.min(100, Math.max(0, n.aggr || 0)) / 100; };
  function farLands(W, u, rng) {
    const n = W.A[u]; if (!n || (n.ai && n.ai.boss) || !P[n.cap]) return false; if (overPaused(W)) { if (n.farWarn) { delete n.farWarn; touch(W, u); } return false; } const held = hexesOf(W, u); if (held.length < OVER.farMin) return false;
    const far = held.filter(h => h != n.cap && !(n.outposts && n.outposts[h]) && !legacy(n, h) && govKm(W, u, h) > OVER.farKm); if (!far.length) { if (n.farWarn) { delete n.farWarn; touch(W, u); } return false; }
    // a 24-hour warning first, like overstretch
    if (!n.farWarn) { n.farWarn = W.now; touch(W, u); note(W, u, 'attack', `⚠ ${far.length} of your provinces lie more than ${num(OVER.farKm)} km from your capital and from every outpost you hold. In ${OVER.graceH} hours they may start to declare independence now and then, more often when stability is low, while you are at war, or when your aggression is high. Developing them (farms, industry, cities) makes each one up to 60% less likely to rebel, and a province within ${num(LOYAL.outKm)} km of one of your outposts is half as likely again. You can also release them, or keep stability high.`); return true; }
    if (W.now - n.farWarn < OVER.graceH * HOUR) return false;
    if (rng() < OVER.farP * far.reduce((t, h) => t + loyalF(n, h), 0) * (1.2 - (n.stability || 0) / 100) * unrestF(W, u)) { const h = leastLoyal(n, far, W, u); return breakAway(W, u, h, 'was too far from the capital and outposts of {n} to govern and declared independence'); }
    return false;
  }
  function neglect(W, u, rng) {
    const n = W.A[u], held = hexesOf(W, u); let hit = false; const ratio = (n.troops || 0) / Math.max(1, held.length * GARRISON), g = ratio >= 1 ? .5 : 1;
    for (const [h, until] of Object.entries(n.unrest || {})) { if (until < W.now || owner(W, h) !== u) { delete n.unrest[h]; continue; } if (rng() < REBEL.spyP * (1 - n.stability / 100) * g * unrestF(W, u) * loyalF(n, h)) { breakAway(W, u, Number(h), 'rose up with foreign-armed separatists and broke away from {n}'); hit = true; } }
    if (held.length >= REBEL.minProv && n.stability < REBEL.st) {
      const p = REBEL.p * (REBEL.st - n.stability) / REBEL.st * (n.approval < 40 ? 1.5 : 1) * g * unrestF(W, u);
      if (rng() < p) { const far = leastLoyal(n, held.filter(h => h != n.cap)); if (far != null && rng() < loyalF(n, far) && breakAway(W, u, far, 'tired of neglect, declared independence')) hit = true; }
    }
    return hit;
  }
  // a breakaway province becomes a small AI nation (called by the server, never by players)
  function foundRebel(W, id, h, info) {
    if (W.A[id] || owner(W, h)) return false; const P_ = P[h]; let name = `Free State of ${P_.n}`.slice(0, 28); if (Object.values(W.A).some(n => n.name.toLowerCase() === name.toLowerCase())) name = `Republic of ${P_.n}`.slice(0, 28);
    if (Object.values(W.A).some(n => n.name.toLowerCase() === name.toLowerCase())) name = (`${P_.n} ` + Math.floor(W.now / 1000 % 1000)).slice(0, 28);
    const n = W.A[id] = normalize({ v: 4, name, color: info.color || COLORS[0], gov: 'dem', created: W.now - 3 * 864e5, cap: h, hexes: { [h]: W.now }, xp: 320, cash: 6e6, pop: 1.2e5, troops: 700, ships: isCoastal(h) ? 2 : 0, air: 0, spies: 2, tech: Math.max(0, (info.tech || 2) - 2), train: 0, infra: 1, fort: 1, tax: 20, approval: 75, stability: 65, aggr: 0,
      res: { food: 400, oil: 150, steel: 150, goods: 80 }, cd: {}, cnt: {}, lastTick: W.now, nextCard: W.now + tq(W, 30 * MIN), cards: [], seen: [], log: [], out: [], rel: {}, trades: [], exp: 0, imp: 0, budget: { ...DEFBUDGET }, debt: 0, unemp: 6, infl: 2, health: 50, edu: 50, iq: 50, morale: 80, nextElection: W.now + tq(W, W.cfg.electionH * HOUR), ai: { p: 'isolationist', rebel: true, from: info.from || null } });
    if (info.dev > 1) n.dev = { [h]: info.dev - 1 }; W.OWN = computeOwn(W.A); n.gdp = gdpTarget(W, id); n.gdpHist = [{ t: W.now, v: n.gdp }]; touch(W, id);
    news(W, id, `${name} has declared independence${info.fromName ? ` from ${info.fromName}` : ''}.`); return name;
  }
  // ---------- the World Games ----------
  const gamesOn = W => !!(W.G && !W.G.over && W.now >= W.G.start && W.now < W.G.end);
  const gamesF = (n, cat) => cat === 'sport' ? 1 + (n.health == null ? 50 : n.health) / 100 : cat === 'science' ? 1 + soft(n.tech, 10) * .06 : 1 + (n.edu == null ? 50 : n.edu) / 100;
  const gamesRank = (G, cat) => Object.entries((G.inv || {})[cat] || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  function gamesCmd(W, u, cat, amt) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!gamesOn(W)) fail('The World Games are not on right now.'); if (!has(GAMES.cats, cat)) fail('Unknown contest.');
    const a = Math.floor(Number(amt)); if (!(a >= GAMES.minGive)) fail(`Invest at least ${money(GAMES.minGive)}.`); if (a > n.cash) fail('You do not have that much money.');
    const G = W.G; G.inv = G.inv || {}; G.inv[cat] = G.inv[cat] || {}; G.spent = G.spent || {}; const pts = Math.round(a * gamesF(n, cat));
    n.cash -= a; G.inv[cat][u] = (G.inv[cat][u] || 0) + pts; G.spent[u] = (G.spent[u] || 0) + a; if (n.ai) G.botSpent = (G.botSpent || 0) + a; W.gch = true; gainXP(W, u, Math.min(30, 2 + Math.round(a / 2e7)));
    const pos = gamesRank(G, cat).findIndex(([v]) => v === u) + 1; touch(W, u);
    return { msg: `${moneyS(a)} invested in the ${GAMES.cats[cat].n} (×${gamesF(n, cat).toFixed(2)} = ${num(pts)} points). You are #${pos}.` };
  }
  // ===================== THE WORLD GAMES, second edition (Dec 5): a squad of athletes, six events through the Games, training, line-ups and tactics =====================
  // Every nation gets six athletes for each Games, drawn from the Games id and the nation, so the server and every screen see the same squad without storing it.
  // Before each event you pick who competes and how hard they go; the event runs at its set time and the result is decided by the athlete's stats, your nation's strengths,
  // the training you paid for and a fair amount of luck. Money still helps (training), but a smart line-up and a well-judged tactic matter as much.
  const GM2 = {
    ev: {
      sprint: { n: '100 m Sprint', ic: '🏃', cat: 'sport', kind: 'race', w: { spd: .75, str: .25 }, nat: 'health', d: 'Pure speed, with a little power out of the blocks.' },
      swim: { n: '200 m Freestyle', ic: '🏊', cat: 'sport', kind: 'race', w: { spd: .45, sta: .45, str: .1 }, nat: 'health', d: 'Speed and stamina in equal parts.' },
      lift: { n: 'Weightlifting', ic: '🏋', cat: 'sport', kind: 'lift', w: { str: .8, nrv: .2 }, nat: 'health', d: 'Strength above all, and nerve for the final lift.' },
      robo: { n: 'Robotics Challenge', ic: '🤖', cat: 'science', kind: 'judge', w: { skl: .7, nrv: .3 }, nat: 'tech', d: 'Skill and a steady hand. Your research level adds to the score.' },
      arts: { n: 'Arts Festival', ic: '🎭', cat: 'culture', kind: 'judge', w: { skl: .6, nrv: .4 }, nat: 'edu', d: 'Artistry and stage nerve. Your education level adds to the score.' },
      marathon: { n: 'Marathon', ic: '🏅', cat: 'sport', kind: 'race', w: { sta: .8, spd: .2 }, nat: 'health', d: 'The finale: stamina, then a little speed for the last mile.' },
      /* Dec 9: six more events, so every athlete in a squad of six has two real choices */
      shoot: { n: '10 m Air Rifle', ic: '🎯', cat: 'sport', kind: 'target', w: { skl: .55, nrv: .45 }, nat: 'health', d: 'Sixty shots at a dot the size of a full stop. Skill, and nerve to hold still.' },
      arch: { n: 'Archery', ic: '🏹', cat: 'sport', kind: 'target', w: { skl: .5, nrv: .35, str: .15 }, nat: 'health', d: 'Seventy metres to the gold. Skill and nerve, and the strength to hold the draw.' },
      cycle: { n: 'Road Cycling', ic: '🚴', cat: 'sport', kind: 'race', w: { sta: .6, spd: .4 }, nat: 'health', d: 'A long road race settled by a sprint: stamina first, then speed.' },
      gym: { n: 'Gymnastics', ic: '🤸', cat: 'sport', kind: 'judge', w: { skl: .5, str: .3, nrv: .2 }, nat: 'health', d: 'Scored by five judges: skill, strength and a clean landing.' },
      jav: { n: 'Javelin', ic: '🔱', cat: 'sport', kind: 'throw', w: { str: .55, spd: .3, skl: .15 }, nat: 'health', d: 'Strength, a fast run-up and a clean release.' },
      row: { n: 'Rowing', ic: '🚣', cat: 'sport', kind: 'race', w: { sta: .5, str: .5 }, nat: 'health', d: 'Two thousand metres of water: stamina and strength in equal parts.' } },
    order: ['sprint', 'shoot', 'robo', 'swim', 'arch', 'cycle', 'arts', 'gym', 'lift', 'jav', 'row', 'marathon'],
    old: ['sprint', 'robo', 'swim', 'arts', 'lift', 'marathon'], /* Games started before Dec 9 keep their six events (G.order is saved on every Games from then on) */
    stats: { spd: 'Speed', sta: 'Stamina', str: 'Strength', skl: 'Skill', nrv: 'Nerve' },
    arch: [['Sprinter', { spd: 80, str: 62, sta: 45, skl: 40, nrv: 55 }], ['Distance runner', { sta: 82, spd: 58, str: 42, skl: 40, nrv: 58 }], ['Swimmer', { spd: 70, sta: 72, str: 55, skl: 42, nrv: 52 }],
      ['Powerlifter', { str: 84, nrv: 60, spd: 40, sta: 50, skl: 38 }], ['Engineer', { skl: 82, nrv: 62, spd: 35, sta: 45, str: 35 }], ['Performer', { skl: 76, nrv: 70, spd: 45, sta: 50, str: 40 }]],
    tac: { safe: { n: 'Play it safe', m: -3, sd: 3, fall: 0, d: 'Smaller swings, a little slower. Almost never fails.' }, steady: { n: 'Steady', m: 0, sd: 5, fall: .01, d: 'The athlete\'s normal race.' }, allout: { n: 'All out', m: 4.5, sd: 8, fall: .1, d: 'Faster on average, but about 1 in 10 crash out with no result.' } },
    /* Dec 9: MONEY NO LONGER BUYS BETTER ATHLETES. A training session is free and is a short mini-game: how well the leader plays sets the gain
       (1 for a poor run or a skipped one, up to 6 for a perfect one). Sessions for one athlete are spaced out by a cooldown (half the gap between two events, at most cdH hours),
       so they have to be earned through the Games, not all at once. natMax: the most a nation's health, research or education can add to a score (it was 6 to 10). */
    train: { max: 4, cdH: 2, lo: 1, hi: 6, skip: 1, minS: 5, openS: 120 }, natMax: 3, vet: { max: 2, b: [3, 2, 1] }, coach: { medal: 10 },
    twoEv: 2, fatigue: 6, lockMin: 10, botMinus: 6,
    med: { prestige: [3, 2, 1], ap: [3, 2, 1], xp: [80, 50, 30], pts: [3, 2, 1] } };
  const gHash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const gRng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const GNAME = { f: ['Amara', 'Lena', 'Sofia', 'Yuki', 'Priya', 'Zara', 'Ines', 'Mei', 'Nadia', 'Freya', 'Aisha', 'Camila', 'Elif', 'Hana', 'Maya', 'Noor', 'Olga', 'Rosa', 'Talia', 'Vera', 'Ada', 'Kemi', 'Lucia', 'Sana'],
    m: ['Kofi', 'Mateo', 'Luka', 'Hiro', 'Arjun', 'Omar', 'Felix', 'Tomas', 'Ivan', 'Kai', 'Diego', 'Emeka', 'Sami', 'Jonas', 'Rafael', 'Malik', 'Pavel', 'Andre', 'Bilal', 'Chen', 'Dario', 'Leon', 'Nico', 'Yusuf'],
    l: ['Okafor', 'Silva', 'Novak', 'Tanaka', 'Mehta', 'Haddad', 'Larsen', 'Kowalski', 'Moreau', 'Rossi', 'Kim', 'Petrov', 'Mendes', 'Adeyemi', 'Lindqvist', 'Costa', 'Nakamura', 'Ibrahim', 'Varga', 'Quinn', 'Duarte', 'Sato', 'Bauer', 'Ndiaye', 'Ortiz', 'Kaya', 'Walsh', 'Abebe'] };
  const GSKIN = ['🏻', '🏼', '🏽', '🏾', '🏿'];
  // Dec 8: choices for each athlete. A FOCUS is a small trade between two stats (net +1), the squad CAPTAIN gets a little extra nerve, and a nickname is only for show.
  // G.pf[u][i] = { focus, nick }; G.cap[u] = athlete index. Changes close once that athlete's first event has closed its entries.
  const GFOCUS = { power: { n: 'Power block', ic: '💪', up: 'str', dn: 'sta' }, speed: { n: 'Speed work', ic: '⚡', up: 'spd', dn: 'str' }, endure: { n: 'Endurance base', ic: '🫁', up: 'sta', dn: 'nrv' }, tech: { n: 'Technique drills', ic: '🎯', up: 'skl', dn: 'spd' }, mind: { n: 'Mental coach', ic: '🧠', up: 'nrv', dn: 'skl' } }, GFX = { up: 3, dn: 2, cap: 2, nick: 14 };
  function gSquad(G, u) { if (!G || !u) return []; const R = gRng(gHash(String(G.id) + '|' + u)), pick = a => a[Math.floor(R() * a.length)], ar = (() => { const z = GM2.arch.map((x, i) => i); for (let k = z.length - 1; k > 0; k--) { const j = Math.floor(R() * (k + 1)); [z[k], z[j]] = [z[j], z[k]]; } return z; })(), /* a fair shuffle: sorting with a random rule gave different squads on different browsers */ star = Math.floor(R() * 6), tr = ((G.tr || {})[u]) || {}, out = [];
    for (let i = 0; i < 6; i++) { const [role, base] = GM2.arch[ar[i]], f = R() < .5, st = {}; for (const k of Object.keys(GM2.stats)) st[k] = Math.round(Math.max(25, Math.min(92, base[k] + (R() - .5) * 18 + (i === star ? 7 : 0))));
      const T = tr[i] || {}; for (const k of Object.keys(GM2.stats)) if (T[k]) st[k] = Math.min(99, st[k] + T[k]);
      const SX = (((G.sx || {})[u]) || {})[i], md = (SX && SX.mod) || {}; for (const k of Object.keys(GM2.stats)) if (md[k]) st[k] = Math.max(10, Math.min(99, st[k] + md[k])); // what has happened to them in the village
      const PF = (((G.pf || {})[u]) || {})[i] || {}, FO = has(GFOCUS, PF.focus || '') ? GFOCUS[PF.focus] : null, isCap = (G.cap || {})[u] === i; if (FO) { st[FO.up] = Math.min(99, st[FO.up] + GFX.up); st[FO.dn] = Math.max(10, st[FO.dn] - GFX.dn); } if (isCap) st.nrv = Math.min(99, st.nrv + GFX.cap);
      let fn = pick(f ? GNAME.f : GNAME.m); for (let g = 0; g < 8 && out.some(o => o.name.split(' ')[0] === fn); g++) fn = pick(f ? GNAME.f : GNAME.m); out.push({ i, name: `${fn} ${pick(GNAME.l)}`, f, skin: GSKIN[Math.floor(R() * 5)], role, star: i === star, st, sess: T.n || 0, focus: FO ? PF.focus : '', cap: isCap, nick: PF.nick || '', mod: md, cond: gCond(G, u, i, Date.now()) }); }
    /* Dec 9: FORM. Medal winners from the last Games come back (G.vet[u], set when the Games start): the same person takes the place of the new athlete with the same
       role and starts a little better (gold +3, silver +2, bronze +1 on every stat). At most GM2.vet.max per nation. */
    { const V = ((G.vet || {})[u]) || [], used = new Set(); for (const v of V.slice(0, GM2.vet.max)) { const o = out.find(x => x.role === v.role && !used.has(x.i)); if (!o || !v.name) continue; used.add(o.i); o.name = String(v.name).slice(0, 40); o.f = !!v.f; if (GSKIN.includes(v.skin)) o.skin = v.skin; o.vet = Math.max(1, Math.min(3, v.b | 0)); for (const k of Object.keys(GM2.stats)) o.st[k] = Math.min(99, o.st[k] + o.vet); } }
    return out; }
  /* who comes back next time: each nation's best medal winners of the Games that just ended */
  function gVets(G) { const out = {}; if (!G || !G.res) return out; const best = {}; for (const ev of gOrd(G)) { const R_ = G.res[ev]; if (!R_) continue; R_.rows.filter(r => !r.dnf).slice(0, 3).forEach((r, i) => { if (r.ind) return; const k = r.u + '|' + r.a, b = GM2.vet.b[i]; if (!best[k] || b > best[k].b) best[k] = { u: r.u, a: r.a, b }; }); }
    for (const x of Object.values(best)) { let sq = []; try { sq = gSquad(G, x.u); } catch (e) {} const a = sq.find(o => o.name === x.a); if (!a) continue; (out[x.u] = out[x.u] || []).push({ name: a.name, f: a.f, skin: a.skin, role: a.role, b: x.b }); }
    for (const u of Object.keys(out)) { const seen = new Set(); out[u] = out[u].sort((p, q) => q.b - p.b).filter(v => !seen.has(v.role) && seen.add(v.role)).slice(0, GM2.vet.max); } return out; }
  const gNat = (n, ev) => { const E = GM2.ev[ev]; if (!n) return 0; const X_ = GM2.natMax; if (E.nat === 'tech') return Math.min(X_, Math.log10(1 + (n.tech || 0)) * 4 * X_ / 10); if (E.nat === 'edu') return Math.max(0, Math.min(X_, ((n.edu == null ? 50 : n.edu) - 30) / 7 * X_ / 10)); return Math.max(0, Math.min(X_, ((n.health == null ? 50 : n.health) - 30) / 11 * X_ / 6)); };
  const gTrainCd = G => Math.min(20 * MIN, Math.max(5 * MIN, (G.end - G.start) / (gOrd(G).length + 1) / 2)), /* Dec 12 (owner): 20 minutes between an athlete's sessions (was up to 2 hours) */ gTrainAt = (G, u, ai) => { const T = (((G.tr || {})[u]) || {})[ai]; return T && T.t ? T.t + gTrainCd(G) : 0; }, gTrainGain = sc => Math.max(GM2.train.lo, Math.min(GM2.train.hi, Math.round(GM2.train.lo + Math.max(0, Math.min(1, Number(sc) || 0)) * (GM2.train.hi - GM2.train.lo))));
  /* COACH RATINGS: training points earned at the mini-games, plus GM2.coach.medal for every medal. Real nations only. */
  function gCoaches(G, A_) { const out = []; if (!G) return out; const med = {}, ent = {}; for (const ev of gOrd(G)) { for (const u of Object.keys((G.ent || {})[ev] || {})) { ent[u] = ent[u] || new Set(); ent[u].add(G.ent[ev][u].a); } const R_ = (G.res || {})[ev]; if (R_) R_.rows.filter(r => !r.dnf).slice(0, 3).forEach(r => { if (!r.ind) med[r.u] = (med[r.u] || 0) + 1; }); }
    for (const u of new Set([...Object.keys(G.tr || {}), ...Object.keys(med), ...Object.keys(ent)])) { const n = A_ && A_[u]; if (!n || n.ai) continue; let pts = 0, ses = 0, best = 0; for (const T of Object.values((G.tr || {})[u] || {})) { pts += T.pts || 0; ses += T.n || 0; best = Math.max(best, T.best || 0); } const m = med[u] || 0, e = ent[u] ? ent[u].size : 0; out.push({ u, name: n.name, pts, ses, avg: ses ? pts / ses : 0, best, med: m, ent: e, per: e ? m / e : 0, score: pts + m * GM2.coach.medal }); }
    return out.sort((x, y) => y.score - x.score || y.per - x.per || y.avg - x.avg); }
  const gBase = (a, ev) => { const w = GM2.ev[ev].w; let s = 0; for (const [k, x] of Object.entries(w)) s += x * (a.st[k] || 0); return s; };
  const gOrd = G => (G && Array.isArray(G.order) && G.order.length ? G.order.filter(ev => GM2.ev[ev]) : GM2.old);
  const gUses = (G, u, ai) => gOrd(G).filter(ev => { const e = ((G.ent || {})[ev] || {})[u]; return e && e.a === ai; });
  const gEvT = (G, ev) => { const O_ = gOrd(G), i = O_.indexOf(ev), N = O_.length; return Math.round(G.start + (G.end - G.start) * (i + 1) / (N + 1)); };
  const gLocked = (G, ev, now) => now >= gEvT(G, ev) - GM2.lockMin * 60e3 || !!((G.res || {})[ev]);
  // what an athlete is expected to score in an event, before luck (shown on the line-up screen so the choice is informed)
  function gExpect(W, G, u, ai, ev, tac) { const n = W.A[u], a = gSquad(G, u)[ai]; if (!a) return 0; const uses = gUses(G, u, ai).filter(x => x !== ev), first = gOrd(G).indexOf(ev) > Math.min(...uses.map(x => gOrd(G).indexOf(x)).concat([99])); return gBase(a, ev) + gNat(n, ev) + (GM2.tac[tac || 'steady'] || GM2.tac.steady).m - (uses.length && first ? GM2.fatigue : 0) - (n && n.ai ? GM2.botMinus : 0); }
  function gamesAct(W, u, c) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const G = W.G; if (!gamesOn(W)) fail('The World Games are not on right now.'); const op = String(c.op || '');
    if (op === 'trainstart' || op === 'train') { const ai = Math.floor(Number(c.a)), k = String(c.stat || ''); const sq = gSquad(G, u), a = sq[ai]; if (!a) fail('Pick an athlete.'); if (!has(GM2.stats, k)) fail('Pick what to train.'); { const cd = gCond(G, u, ai, W.now); if (cd) fail(`${a.name} cannot train right now (${GK[cd.k][1].toLowerCase()}).`); }
      { const us = gUses(G, u, ai); if (us.length && us.every(ev => gLocked(G, ev, W.now))) fail(`${a.name} has no events left at these Games.`); } if (a.sess >= GM2.train.max) fail(`${a.name} has done all ${GM2.train.max} training sessions for these Games.`);
      { const at = gTrainAt(G, u, ai); if (W.now < at) fail(`${a.name} is resting after the last session. The next one opens in ${fmtT(at - W.now)}.`); }
      G.tp = G.tp || {};
      if (op === 'trainstart') { G.tp[u] = { a: ai, k, t: W.now }; W.gch = true; return { ok: true, msg: '' }; }
      /* the result of the mini-game. A session that was never opened, or that came back impossibly fast, counts as skipped (the minimum gain). */
      const P_ = G.tp[u], played = !c.skip && P_ && P_.a === ai && P_.k === k && W.now - P_.t >= GM2.train.minS * 1e3 && W.now - P_.t <= GM2.train.openS * 1e3, sc = played ? Math.max(0, Math.min(1, Number(c.score) || 0)) : 0, gain = played ? gTrainGain(sc) : GM2.train.skip; delete G.tp[u];
      G.tr = G.tr || {}; G.tr[u] = G.tr[u] || {}; const T = G.tr[u][ai] = G.tr[u][ai] || {}; T[k] = (T[k] || 0) + gain; T.n = (T.n || 0) + 1; T.t = W.now; T.pts = (T.pts || 0) + gain; T.best = Math.max(T.best || 0, gain); W.gch = true; touch(W, u); gainXP(W, u, played ? 5 + gain : 3);
      return { msg: `🏋 ${a.name} trained ${GM2.stats[k].toLowerCase()}: +${gain}${played ? (gain >= GM2.train.hi ? '. A perfect session!' : gain >= 4 ? '. A good session.' : '.') : ' (quick session)'}`, gain }; }
    if (op === 'focus' || op === 'captain' || op === 'nick') { const ai = Math.floor(Number(c.a)), sq = gSquad(G, u), a = sq[ai]; if (!a) fail('Pick an athlete.'); const shut = i => gUses(G, u, i).some(ev => gLocked(G, ev, W.now));
      G.pf = G.pf || {}; G.pf[u] = G.pf[u] || {}; const PF = G.pf[u][ai] = G.pf[u][ai] || {};
      if (op === 'nick') { const nm = String(c.name || '').replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, GFX.nick); if (nm) PF.nick = nm; else delete PF.nick; W.gch = true; touch(W, u); return { msg: nm ? `${a.name} will go by "${nm}".` : `${a.name}'s nickname was removed.` }; }
      if (op === 'focus') { const k = String(c.k || ''); if (k && !has(GFOCUS, k)) fail('Unknown focus.'); if (shut(ai)) fail(`${a.name} is already competing or has competed. Set the focus before their first event.`); if (k) PF.focus = k; else delete PF.focus; W.gch = true; touch(W, u);
        return { msg: k ? `${GFOCUS[k].ic} ${a.name}: ${GFOCUS[k].n} (+${GFX.up} ${GM2.stats[GFOCUS[k].up].toLowerCase()}, −${GFX.dn} ${GM2.stats[GFOCUS[k].dn].toLowerCase()}).` : `${a.name} is back on a balanced programme.` }; }
      G.cap = G.cap || {}; const old = G.cap[u]; if (old === ai) fail(`${a.name} is already the captain.`); if (shut(ai) || (old != null && shut(old))) fail('The captain can only change before the old and the new captain have competed.'); G.cap[u] = ai; W.gch = true; touch(W, u); return { msg: `🎖 ${a.name} is your squad captain: +${GFX.cap} nerve.` }; }
    if (op === 'enter') { const ev = String(c.ev || ''); if (!has(GM2.ev, ev)) fail('Unknown event.'); if (gLocked(G, ev, W.now)) fail('Entries for that event have closed.'); G.ent = G.ent || {}; G.ent[ev] = G.ent[ev] || {};
      if (c.a == null || c.a === '' || c.a === -1 || c.a === '-1') { delete G.ent[ev][u]; W.gch = true; touch(W, u); return { msg: `Withdrawn from the ${GM2.ev[ev].n}.` }; }
      const ai = Math.floor(Number(c.a)), tac = has(GM2.tac, String(c.tac || '')) ? String(c.tac) : 'steady', sq = gSquad(G, u), a = sq[ai]; if (!a) fail('Pick an athlete.'); { const cd = gCond(G, u, ai, W.now); if (cd && (cd.k === 'ban' || cd.k === 'dead' || cd.k === 'gone' || cd.until > gEvT(G, ev) - GM2.lockMin * 60e3)) fail(`${a.name} cannot compete in this event (${GK[cd.k][1].toLowerCase()}).`); }
      const other = gUses(G, u, ai).filter(x => x !== ev); if (other.length >= GM2.twoEv) fail(`${a.name} is already in ${GM2.twoEv} events. Each athlete can enter at most ${GM2.twoEv}.`);
      G.ent[ev][u] = { a: ai, tac, t: W.now }; W.gch = true; touch(W, u); gainXP(W, u, 3); const ex = gExpect(W, G, u, ai, ev, tac);
      return { msg: `${GM2.ev[ev].ic} ${a.name} will compete in the ${GM2.ev[ev].n} (${GM2.tac[tac].n.toLowerCase()}). Expected score ${ex.toFixed(1)}.` }; }
    if (op === 'story') return gStoryAns(W, u, c.id, c.opt);
    fail('Unknown action.'); }
  // ---------- ATHLETE STORIES (Dec 5): life in the athletes' village. Every couple of hours something happens to one of your athletes: an injury, an arrest, a doping test,
  // a viral video, a bribe, a tragedy. You choose what to do; the outcome is partly luck. Injured, sick, jailed, suspended or banned athletes cannot compete while it lasts;
  // an athlete who dies or defects is gone for these Games. Hours scale with the length of the Games (written for a 24-hour Games). Costs are hours of your own tax income.
  const GST = { everyH: 2.5, maxPend: 2, expMin: 90, feed: 80, log: 40, costMin: 2e5, aiEveryH: 6 };
  const GK = { inj: ['🤕', 'Injured'], sick: ['🤒', 'Sick'], jail: ['🚔', 'In custody'], susp: ['⛔', 'Suspended'], ban: ['🚫', 'Banned'], dead: ['🕊', 'Died'], gone: ['✈', 'Defected'], away: ['🏠', 'Gone home'] };
  // each story: key, picture, weight, mood colour, title, text ({a} = athlete, {b} = teammate, {n} = nation, {s} = she/he, {o} = her/his) and choices with outcomes [chance, effects, text]
  const GSC = [
    { k: 'bail', ic: '🚔🍻', w: 5, mood: 'bad', t: 'Arrested after a bar fight', x: '{a} was arrested at 3 a.m. after a brawl in a downtown bar. The police say a camera crew filmed everything. {s} is sitting in a cell.',
      o: [{ n: 'Pay the bail', c: 1, h: 'Out tonight, but the papers love it.', r: [[1, { nrv: -2 }, '{a} walked out of the station at dawn, sunglasses on, saying nothing.']] },
        { n: 'Let justice run its course', h: 'The rule of law is popular at home.', def: 1, r: [[.6, { jail: 10, ap: 2 }, 'The judge kept {a} in custody for ten hours. Back home, people approve of the tough line.'], [.4, { jail: 3, ap: 1 }, 'The charges were dropped after three hours. {a} is free.']] },
        { n: 'Lean on the host government', h: 'A diplomatic phone call. It may work.', r: [[.55, {}, 'One phone call later {a} was released with an apology.'], [.45, { jail: 6, pres: -1 }, 'The host government resented the pressure. {a} stays locked up for six hours and the story made world news.']] }] },
    { k: 'hamstring', ic: '🦵⚡', w: 7, mood: 'bad', t: 'Hamstring pull in training', x: '{a} pulled up halfway through a training sprint, clutching the back of the leg. The team doctor says it could be minor, or it could get much worse.',
      o: [{ n: 'Rest completely', h: 'Out for a while, then back at full strength.', def: 1, r: [[1, { inj: 6 }, '{a} is resting with ice and physio for six hours.']] },
        { n: 'Painkillers, and compete', h: 'No time lost, but slower and a risk.', r: [[.75, { spd: -6 }, '{a} will run on painkillers: slower, but available.'], [.25, { inj: 20, spd: -6 }, 'The leg gave way completely. {a} is out for twenty hours.']] },
        { n: 'Fly in a top surgeon', c: 2, h: 'Expensive, quick and safe.', r: [[1, { inj: 2 }, 'A world-famous specialist treated {a}, who will be back in two hours.']] }] },
    { k: 'doping', ic: '🧪❗', w: 4, mood: 'bad', t: 'Failed doping test', x: 'A random test on {a} came back positive for a banned substance. {s} swears it is a mistake. The press already knows.',
      o: [{ n: 'Appeal to the court of sport', c: 1, h: 'Lawyers are expensive. It could go either way.', r: [[.5, {}, 'The B sample came back clean. {a} is cleared and the lab apologised.'], [.5, { ban: 1, pres: -2 }, 'The appeal failed. {a} is banned from the rest of the Games.']] },
        { n: 'Accept the ban quietly', h: 'Out of the Games, but the story dies fast.', def: 1, r: [[1, { ban: 1, pres: -1 }, '{a} accepted a ban for the rest of the Games and flew home.']] },
        { n: 'Blame the lab loudly', h: 'Popular at home if it works. Ugly if it does not.', r: [[.3, { ap: 2 }, 'The lab admitted a mix-up. {a} is cleared and a national hero.'], [.7, { ban: 1, pres: -3, ap: -2 }, 'The lab proved its work. {a} is banned and {n} looks foolish.']] }] },
    { k: 'viral', ic: '📱🔥', w: 6, mood: 'good', t: 'A viral sensation', x: 'A clip of {a} dancing in the athletes\' village has 40 million views. Sponsors are calling.',
      o: [{ n: 'Sign the sponsorship deal', h: 'Money for the treasury, but a distraction.', r: [[1, { cash: 2, nrv: -2, ap: 1 }, '{a} signed a huge deal. The treasury gets a cut, the photo shoots eat into focus.']] },
        { n: 'Stay focused on the Games', h: 'No money, sharper nerve.', def: 1, r: [[1, { nrv: 3 }, '{a} turned the deals down until after the Games. The coaches love it.']] }] },
    { k: 'breakup', ic: '💔📰', w: 4, mood: 'bad', t: 'A very public breakup', x: '{a}\'s partner announced their breakup on social media, in the middle of the Games, with photos.',
      o: [{ n: 'Give {o} a day off', h: 'Time lost, then back stronger.', r: [[1, { away: 3, nrv: 4 }, '{a} took three hours away from everything and came back saying {s} has never been more focused.']] },
        { n: 'Push on with training', def: 1, h: 'No time lost, but shaken.', r: [[1, { nrv: -5 }, '{a} is training, but clearly not all there.']] }] },
    { k: 'foodpoison', ic: '🍤🤢', w: 5, mood: 'bad', t: 'Food poisoning in the village', x: 'Bad seafood at the village canteen. {a} has spent the night on the bathroom floor.',
      o: [{ n: 'Call the team doctor', c: .5, h: 'A drip and rest: back soon.', r: [[1, { sick: 1 }, 'After a drip and a sleep, {a} will be fine in an hour.']] },
        { n: 'Tough it out', def: 1, h: 'Weaker, and it might get worse.', r: [[.7, { sta: -4 }, '{a} is drained but on their feet.'], [.3, { sick: 6, sta: -4 }, 'It got worse. {a} is bedridden for six hours.']] }] },
    { k: 'defect', ic: '✈🏳', w: 2, mood: 'bad', t: 'A rival wants to sign your star', x: 'A wealthy rival nation has offered {a} citizenship, a mansion and a lifetime salary to switch flags before the next event.',
      o: [{ n: 'Match the offer', c: 3, h: 'Expensive, but they stay and feel valued.', r: [[1, { nrv: 4 }, '{a} signed a new deal and posted a photo with the flag of {n}.']] },
        { n: 'Appeal to patriotism', def: 1, h: 'Free, and usually works.', r: [[.65, { nrv: 5, ap: 1 }, '"I was born for {n}," {a} told the press. The nation is moved.'], [.35, { gone: 1, pres: -1 }, '{a} took the offer and defected. A national scandal.']] },
        { n: 'Let them go', h: 'Gone, but you keep your dignity.', r: [[1, { gone: 1 }, '{a} has left the team and the country. The squad carries on without them.']] }] },
    { k: 'coach', ic: '🧑‍🏫⭐', w: 5, mood: 'good', t: 'A legendary coach is available', x: 'A coach who has produced eleven gold medallists is between jobs and in town. {s} wants to work with {a}.',
      o: [{ n: 'Hire the coach', c: 2, h: 'A big boost to their best stat.', r: [[1, { main: 6 }, 'Two sessions with the legend and {a} looks transformed.']] },
        { n: 'Decline', def: 1, h: 'Save the money.', r: [[1, {}, 'The coach signed with another nation instead.']] }] },
    { k: 'paparazzi', ic: '📸🥂', w: 5, mood: 'bad', t: 'Party photos leak', x: 'Photos of {a} at a rooftop party at 4 a.m., two days before competing, are on every front page.',
      o: [{ n: 'Fine them privately', c: .3, h: 'A quiet word and a fine.', def: 1, r: [[1, { nrv: -2 }, '{a} apologised to the team. The story faded.']] },
        { n: 'Suspend them for a while', h: 'Strict, and people respect it.', r: [[1, { susp: 4, ap: 2 }, '{a} is suspended for four hours. Back home, the discipline is applauded.']] },
        { n: 'Say nothing', h: 'It might blow over.', r: [[.5, {}, 'The press moved on to the next scandal.'], [.5, { pres: -1, nrv: -3 }, 'The silence made it worse. The photos are now a meme.']] }] },
    { k: 'crash', ic: '🚗💥', w: 1.5, mood: 'tragic', t: 'Car crash on the way to the stadium', x: 'The team car carrying {a} was hit by a truck at an intersection. {s} is being pulled from the wreck and rushed to hospital.',
      o: [{ n: 'Fly them to the best trauma centre', c: 2, h: 'The best chance of a good outcome.', def: 0, r: [[.7, { inj: 8 }, '{a} has a broken wrist and bruises, and will be out for eight hours.'], [.27, { inj: 40 }, '{a} has serious injuries and will miss the rest of the Games, but will recover.'], [.03, { dead: 1 }, 'Despite every effort, {a} died in hospital. The whole Games stand in silence.']] },
        { n: 'Trust the local hospital', def: 1, h: 'Free. Less certain.', r: [[.6, { inj: 10 }, '{a} has a concussion and broken ribs and will be out for ten hours.'], [.32, { inj: 40 }, '{a} has serious injuries and will miss the rest of the Games.'], [.08, { dead: 1 }, '{a} did not survive the crash. Flags at the village fly at half-mast.']] }] },
    { k: 'spy', ic: '🕵📁', w: 2, mood: 'bad', t: 'Accused of spying', x: 'Security at the host\'s ministry stopped {a} with photographs of a military base on {o} phone. {s} says {s} was just sightseeing.',
      o: [{ n: 'Negotiate quietly', c: 2, h: 'Pay for discretion.', r: [[1, { nrv: -2 }, 'After a long night of talks {a} was released without charge.']] },
        { n: 'Deny everything', def: 1, h: 'Free, and a gamble.', r: [[.5, {}, 'There was no case. {a} was released with an apology.'], [.5, { jail: 16, pres: -1 }, '{a} is being held for questioning for sixteen hours.']] }] },
    { k: 'pb', ic: '⏱🔥', w: 6, mood: 'good', t: 'A personal best in practice', x: '{a} just smashed a personal best in training. The coaches are grinning.',
      o: [{ n: 'Celebrate with the team', def: 1, h: 'Spirits up.', r: [[1, { main: 3, nrv: 2 }, 'The whole squad celebrated. {a} is flying.']] },
        { n: 'Keep it quiet', h: 'Rivals will not see it coming.', r: [[1, { main: 4 }, 'Not a word to the press. {a} quietly keeps getting better.']] }] },
    { k: 'dog', ic: '🐕❤', w: 4, mood: 'good', t: 'A stray dog adopts {a}', x: 'A scruffy stray has followed {a} around the village for three days. The internet has named it after your capital.',
      o: [{ n: 'Let them keep it', h: 'Happy athlete, happy public.', def: 1, r: [[1, { nrv: 3, ap: 1 }, 'The dog now has its own accreditation badge. Everyone loves it.']] },
        { n: 'No pets in the village', h: 'Rules are rules.', r: [[1, { nrv: -2 }, 'The dog went to a shelter. {a} is sulking.']] }] },
    { k: 'bribe', ic: '💰🤝', w: 3, mood: 'bad', t: 'An offer to throw the race', x: 'A man in a hotel lobby offered {a} a suitcase of cash to finish outside the medals. {s} came straight to you.',
      o: [{ n: 'Report it to the authorities', def: 1, h: 'The honest choice. The world notices.', r: [[1, { pres: 2, nrv: 3 }, 'A betting ring was arrested. {a} is praised around the world.']] },
        { n: 'Take the money', h: 'Cash now. If anyone finds out…', r: [[.6, { cash: 3, nrv: -3 }, 'The money is in the treasury. Nobody seems to know.'], [.4, { ban: 1, pres: -4, cash: 3 }, 'It was a sting. {a} is banned and {n} is in disgrace.']] }] },
    { k: 'supplement', ic: '💊🧬', w: 3, mood: 'risk', t: 'An experimental supplement', x: 'A team scientist has a new supplement. It is not on the banned list yet. It might be soon.',
      o: [{ n: 'Use it', h: 'A real boost, and a real risk.', r: [[.75, { main: 6 }, '{a} feels incredible. The numbers are up.'], [.25, { ban: 1, pres: -2 }, 'It was added to the banned list overnight. {a} tested positive.']] },
        { n: 'Refuse', def: 1, h: 'Clean and safe.', r: [[1, {}, 'The supplement went in the bin.']] }] },
    { k: 'sabotage', ic: '🔧⚠', w: 3, mood: 'bad', t: 'Equipment tampered with', x: 'Someone loosened the bolts on {a}\'s equipment overnight. Security footage is blurry.',
      o: [{ n: 'Investigate', c: 1, h: 'Find out who did it.', r: [[.6, { nrv: 3, pres: 1 }, 'A rival team official was caught and expelled. {a} feels avenged.'], [.4, { nrv: -1 }, 'The culprit was never found.']] },
        { n: 'Replace everything', c: .3, def: 1, h: 'New kit, no fuss.', r: [[1, {}, 'Brand-new equipment arrived within the hour.']] },
        { n: 'Ignore it', h: 'Save money, use what is there.', r: [[1, { skl: -4, str: -2 }, '{a} is using patched-up gear and it shows.']] }] },
    { k: 'tv', ic: '📺🎤', w: 4, mood: 'good', t: 'Invited onto national TV', x: 'The biggest talk show back home wants {a} live, tonight, via satellite.',
      o: [{ n: 'Accept', h: 'The public loves it, but it is late.', r: [[1, { ap: 2, nrv: -2 }, '{a} was charming. Approval at home is up.']] },
        { n: 'Decline politely', def: 1, h: 'An early night.', r: [[1, { nrv: 2 }, '{a} slept nine hours.']] }] },
    { k: 'grief', ic: '🕯📞', w: 2, mood: 'sad', t: 'Sad news from home', x: '{a}\'s grandmother, who raised {o}, has died. The funeral is in two days.',
      o: [{ n: 'Fly home for the funeral', h: 'Gone for a while, and comes back inspired.', r: [[1, { away: 6, nrv: 6, ap: 1 }, '{a} flew home and returned saying {s} will compete for her.']] },
        { n: 'Stay and compete', def: 1, h: 'Available, but grieving.', r: [[1, { nrv: -4 }, '{a} stayed, with a black armband on {o} kit.']] }] },
    { k: 'protest', ic: '📢🪧', w: 3, mood: 'bad', t: 'Protest outside the team hotel', x: 'Hundreds of protesters are outside your team hotel, chanting against {n}. Nobody slept.',
      o: [{ n: 'Hire extra security', c: 1, def: 1, h: 'Calm returns.', r: [[1, {}, 'A security ring went up. The team slept.']] },
        { n: 'Move hotels', h: 'Free, but tiring.', r: [[1, { sta: -2 }, 'The team moved across town at midnight.']] },
        { n: 'Have {a} meet the protesters', h: 'Bold. Could win hearts.', r: [[.5, { ap: 2, pres: 1 }, '{a} listened, shook hands, and the photo went around the world.'], [.5, { nrv: -3 }, 'It turned ugly. {a} was rattled.']] }] },
    { k: 'teamfight', ic: '🥊👥', w: 3, mood: 'bad', two: 1, t: 'A fight inside the team', x: '{a} and {b} came to blows in the canteen over a seat on the bus. Both are sulking.',
      o: [{ n: 'Team-building retreat', c: 1, h: 'Mend the squad.', r: [[1, { nrv: 2, bnrv: 2 }, 'A day of kayaking later, {a} and {b} are friends again.']] },
        { n: 'Bench {a}, who started it', h: 'One suspended, the other backed.', r: [[1, { susp: 4, bnrv: 3 }, '{a} is suspended for four hours. {b} feels backed.']] },
        { n: 'Let them sort it out', def: 1, h: 'It might fester.', r: [[1, { nrv: -3, bnrv: -3 }, 'They are not speaking. The whole team feels it.']] }] },
    { k: 'flag', ic: '🚩✨', w: 4, mood: 'good', t: 'Chosen as flag bearer', x: 'The team captains voted for {a} to carry the flag of {n} at the next ceremony.',
      o: [{ n: 'Accept the honour', def: 1, h: 'A proud moment.', r: [[1, { nrv: 5, ap: 1 }, '{a} carried the flag. The nation watched with pride.']] },
        { n: 'Give it to a veteran', h: 'Humble, and the team respects it.', r: [[1, { nrv: 2, pres: 1 }, '{a} handed the honour to an older teammate. The world noticed the gesture.']] }] },
    { k: 'heat', ic: '🌡☀', w: 4, mood: 'bad', t: 'A brutal heatwave', x: 'It is 44 °C at the training ground. {a} is struggling.',
      o: [{ n: 'Ice baths and a hydration plan', c: .3, def: 1, h: 'Keeps them healthy.', r: [[1, {}, 'Ice vests and electrolytes kept {a} fresh.']] },
        { n: 'Train through it', h: 'Tougher, but risky.', r: [[.7, { sta: 2 }, '{a} came through it stronger.'], [.3, { sick: 4 }, '{a} collapsed with heatstroke and is out for four hours.']] }] },
    { k: 'charm', ic: '🍀🔎', w: 3, mood: 'risk', t: 'Lucky charm lost', x: '{a} has lost the lucky bracelet {s} has worn at every competition since childhood.',
      o: [{ n: 'Search the whole village', c: .2, h: 'It is out there somewhere.', r: [[.7, { nrv: 3 }, 'A cleaner found it under a bench. {a} cried with relief.'], [.3, { nrv: -2 }, 'It was never found.']] },
        { n: 'It is just a bracelet', def: 1, h: 'Move on.', r: [[1, { nrv: -1 }, '{a} is pretending not to mind.']] }] },
    { k: 'kidnap', ic: '🚐❓', w: .8, mood: 'tragic', t: '{a} is missing', x: '{a} did not come back from a morning run. {o} phone is off. Police have found a shoe by the road.',
      o: [{ n: 'Pay for a private search team', c: 2, h: 'The fastest way to find them.', r: [[.85, { away: 4, nrv: -3 }, 'Found, shaken but unhurt, after four hours: {a} had been robbed and left far out of town.'], [.15, { dead: 1 }, 'The search ended in tragedy. {a} has been found dead. The Games mourn.']] },
        { n: 'Leave it to the police', def: 1, h: 'Free. Slower.', r: [[.75, { away: 8, nrv: -4 }, 'The police found {a} after eight hours, robbed and abandoned.'], [.25, { dead: 1 }, '{a} was found dead. An investigation has begun.']] }] },
    { k: 'mentor', ic: '🎖🗣', w: 3, mood: 'good', t: 'A former champion offers advice', x: 'A retired Olympic champion from {n} has asked to spend an afternoon with {a}.',
      o: [{ n: 'Yes, of course', def: 1, h: 'Calm and confidence.', r: [[1, { nrv: 4 }, 'Three hours of stories later, {a} looks ten feet tall.']] }] },
    { k: 'rival', ic: '😤🎙', w: 4, mood: 'risk', t: 'A rival trash-talks {a}', x: 'At a press conference, the favourite in {a}\'s event called {o} "a tourist with a tracksuit".',
      o: [{ n: 'Fire back', h: 'It could fire them up, or get in their head.', r: [[.5, { nrv: 5 }, '{a}\'s reply went viral and {s} is buzzing.'], [.5, { nrv: -3 }, 'The row got personal and {a} lost sleep over it.']] },
        { n: 'Say nothing', def: 1, h: 'Let the results speak.', r: [[1, { nrv: 2 }, '{a} smiled and said nothing. The rival looks nervous.']] }] },
    { k: 'flu', ic: '🤧🦠', w: 4, mood: 'bad', t: 'A flu outbreak in the village', x: 'Half the athletes on {a}\'s floor have a fever. {a} has started coughing.',
      o: [{ n: 'Isolate {o} in a hotel', c: .5, h: 'Shorter illness.', r: [[1, { sick: 2 }, '{a} is isolating with soup and box sets for two hours.']] },
        { n: 'Keep training lightly', def: 1, h: 'It might pass, or spread.', r: [[.5, { sta: -3 }, '{a} shook it off with a stuffy nose.'], [.5, { sick: 6 }, 'The fever hit hard. {a} is out for six hours.']] }] }
  ];
  const GSCK = Object.fromEntries(GSC.map(s => [s.k, s]));
  const gScale = G => clamp(((G.end || 0) - (G.start || 0)) / (24 * HOUR), .25, 2);
  const gCond = (G, u, ai, now) => { const x = (((G.sx || {})[u]) || {})[ai]; if (!x || !x.k) return null; if (x.perm || !(x.until > 0) || x.until > (now || Date.now())) return { k: x.k, until: x.perm ? 0 : x.until, why: x.why || '' }; return null; };
  const gAvail = (G, u, ai, now) => !gCond(G, u, ai, now);
  function gTxt(s, a, b, n) { const she = a && a.f ? 'she' : 'he', her = a && a.f ? 'her' : 'his'; return String(s).replace(/\{a\}/g, a ? a.name : 'An athlete').replace(/\{b\}/g, b ? b.name : 'a teammate').replace(/\{n\}/g, n ? n.name : 'the nation').replace(/\{s\}/g, she).replace(/\{o\}/g, her).replace(/(^|[.!?]\s+)(she|he|her|his)\b/g, (m, p, w) => p + w[0].toUpperCase() + w.slice(1)); }
  const gCost = (W, u, h) => h ? Math.max(GST.costMin, Math.round(incH(W, u) * h * .5 / 1e5) * 1e5) : 0; // one unit = half an hour of tax income
  function gFeed(G, e) { G.feed = [{ t: Date.now(), ...e }, ...(G.feed || [])].slice(0, GST.feed); }
  // a new story for one nation (or null if nothing fits)
  function gStoryDraw(W, G, u, rng) { const n = W.A[u]; if (!n || n.cap == null) return null; rng = rng || Math.random; const sq = gSquad(G, u).filter(a => gAvail(G, u, a.i, W.now)); if (!sq.length) return null;
    const pend = ((G.cards || {})[u]) || []; const used = new Set(pend.map(c => c.k)); const recent = new Set((((G.log || {})[u]) || []).slice(0, 6).map(x => x.k));
    const pool = GSC.filter(s => !used.has(s.k) && !recent.has(s.k) && (!s.two || sq.length >= 2)); if (!pool.length) return null; let r = rng() * pool.reduce((t, s) => t + s.w, 0), S = pool[0]; for (const s of pool) { r -= s.w; if (r <= 0) { S = s; break; } }
    const a = sq[Math.floor(rng() * sq.length)], b = S.two ? sq.filter(x => x.i !== a.i)[Math.floor(rng() * (sq.length - 1))] : null;
    const card = { id: Math.floor(rng() * 1e9).toString(36), k: S.k, a: a.i, b: b ? b.i : null, t: W.now, exp: W.now + GST.expMin * MIN };
    G.cards = G.cards || {}; G.cards[u] = [...pend, card]; W.gch = true; if (!n.ai) note(W, u, 'event', `📰 Athletes' village: ${gTxt(S.t, a, b, n)}. Open the World Games to decide what to do.`); return card; }
  // apply one outcome
  function gEff(W, G, u, a, b, E) { const n = W.A[u], sc = gScale(G), sx = G.sx = G.sx || {}, me = sx[u] = sx[u] || {}, X = me[a.i] = me[a.i] || {}, mod = X.mod = X.mod || {}, out = [];
    const bump = (who, k, v) => { const Y = me[who] = me[who] || {}, M = Y.mod = Y.mod || {}; M[k] = clamp((M[k] || 0) + v, -30, 25); };
    for (const k of Object.keys(GM2.stats)) if (E[k]) bump(a.i, k, E[k]);
    if (E.main) { const top = Object.entries(a.st).sort((x, y) => y[1] - x[1])[0][0]; bump(a.i, top, E.main); }
    if (E.bnrv && b) bump(b.i, 'nrv', E.bnrv);
    for (const k of ['inj', 'sick', 'jail', 'susp', 'away']) if (E[k]) { X.k = k; X.until = W.now + Math.round(E[k] * sc * HOUR); X.perm = 0; }
    for (const k of ['ban', 'dead', 'gone']) if (E[k]) { X.k = k; X.perm = 1; X.until = 0; }
    if (E.cash) { const v = gCost(W, u, E.cash); n.cash += v; n.rev = (n.rev || 0) + v; out.push(`+${money(v)}`); }
    if (E.pres) { n.prestige = Math.max(0, (n.prestige || 0) + E.pres); out.push(`${E.pres > 0 ? '+' : ''}${E.pres} prestige`); }
    if (E.ap) { W._src = 'World Games: athletes\' village'; applyEff(W, u, { boost: { ap: E.ap, h: 24 } }); W._src = ''; out.push(`${E.ap > 0 ? '+' : ''}${E.ap} approval for a day`); }
    if (E.dead) { W._src = 'World Games: a national tragedy'; applyEff(W, u, { boost: { ap: -3, h: 24 } }); W._src = ''; n.prestige = (n.prestige || 0) + 1; }
    touch(W, u); W.gch = true; return out; }
  function gStoryAns(W, u, id, oi, rng) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const G = W.G; if (!G || !G.v2) fail('The World Games are not on.'); if (G.over || W.now >= G.end) fail('The World Games are over.'); rng = rng || Math.random;
    const L = ((G.cards || {})[u]) || [], card = L.find(c => c.id === String(id)); if (!card) fail('That story has already been decided.'); const S = GSCK[card.k]; if (!S) fail('Unknown story.');
    oi = oi == null ? S.o.findIndex(o => o.def) : Math.floor(Number(oi)); const O = S.o[oi]; if (!O) fail('Pick one of the choices.');
    const sq = gSquad(G, u), a = sq[card.a], b = card.b != null ? sq[card.b] : null; if (!a) fail('That athlete is no longer in the squad.');
    const cost = gCost(W, u, O.c || 0); if (cost && !card.auto && (n.cash || 0) < cost) fail(`That costs ${money(cost)}.`); if (cost && (n.cash || 0) >= cost) { n.cash -= cost; n.spent = (n.spent || 0) + cost; G.spent = G.spent || {}; G.spent[u] = (G.spent[u] || 0) + cost; }
    let roll = rng(), R = O.r[O.r.length - 1]; for (const x of O.r) { roll -= x[0]; if (roll <= 0) { R = x; break; } }
    const extra = gEff(W, G, u, a, b, R[1]), txt = gTxt(R[2], a, b, n), title = gTxt(S.t, a, b, n);
    G.cards[u] = L.filter(c => c !== card); G.log = G.log || {}; G.log[u] = [{ t: W.now, k: S.k, ic: S.ic, a: a.i, title, ch: gTxt(O.n, a, b, n), txt, mood: S.mood, cost, extra, auto: card.auto ? 1 : 0, eff: R[1] }, ...(G.log[u] || [])].slice(0, GST.log);
    const E = R[1], big = E.dead || E.gone || E.ban || E.jail || (E.inj && E.inj >= 10) || S.mood === 'good' && (E.cash || E.pres > 0 || E.main >= 6);
    if (big) gFeed(G, { u, name: n.name, a: a.name, ic: E.dead ? '🕊' : E.gone ? '✈' : E.ban ? '🚫' : E.jail ? '🚔' : E.inj ? '🤕' : S.ic.slice(0, 2), txt, mood: E.dead ? 'tragic' : S.mood });
    if (E.dead) news(W, u, `🕊 ${n.name} mourns ${a.name}, who died during the World Games.`);
    return { msg: `${S.ic} ${txt}${extra.length ? ' (' + extra.join(', ') + ')' : ''}${cost ? ` · ${money(cost)} spent` : ''}`, story: { k: S.k, txt } }; }
  // every loop of the server while the Games run: new stories, expired decisions, and incidents among the AI nations' athletes
  function gStoryTick(W, G, rng, dtMin) { if (G && G.v2 && (G.over || W.now >= G.end) && G.cards && Object.keys(G.cards).length) { G.cards = {}; W.gch = true; } /* stories never outlive the Games */ if (!G || !G.v2 || G.over || W.now < G.start || W.now >= G.end) return; rng = rng || Math.random; const dt = dtMin || .5;
    for (const [u, L] of Object.entries(G.cards || {})) for (const c of (L || []).slice()) if (c.exp <= W.now) { c.auto = 1; try { gStoryAns(W, u, c.id, null, rng); } catch (e) { G.cards[u] = (G.cards[u] || []).filter(x => x !== c); } }
    for (const u of Object.keys(W.A)) { const n = W.A[u]; if (!n || n.cap == null || (n.ai && n.ai.boss)) continue;
      if (!n.ai) { if ((((G.cards || {})[u]) || []).length >= GST.maxPend) continue; if (rng() < dt / (GST.everyH * 60)) gStoryDraw(W, G, u, rng); }
      else if (rng() < dt / (GST.aiEveryH * 60)) { const sq = gSquad(G, u).filter(a => gAvail(G, u, a.i, W.now)); if (!sq.length) continue; const a = sq[Math.floor(rng() * sq.length)], p = rng();
        const E = p < .45 ? { inj: 6 + rng() * 10 } : p < .65 ? { sick: 4 } : p < .8 ? { jail: 6 } : p < .9 ? { ban: 1 } : p < .97 ? { main: 5 } : { gone: 1 }, sx = G.sx = G.sx || {}, me = sx[u] = sx[u] || {};
        gEff(W, G, u, a, null, E); const t = E.inj ? `${a.name} of ${n.name} was injured in training.` : E.sick ? `${a.name} of ${n.name} is ill and out for a few hours.` : E.jail ? `${a.name} of ${n.name} was arrested after a night out.` : E.ban ? `${a.name} of ${n.name} failed a doping test and is banned.` : E.main ? `${a.name} of ${n.name} set a stunning personal best in practice.` : `${a.name} of ${n.name} has defected to another nation.`;
        gFeed(G, { u, name: n.name, a: a.name, ic: E.inj ? '🤕' : E.sick ? '🤒' : E.jail ? '🚔' : E.ban ? '🚫' : E.main ? '⏱' : '✈', txt: t, mood: E.main ? 'good' : 'bad' }); void me; } } }
  // run one event: every entry gets a score from stats, nation, tactic and luck; the top three non-fallers take the medals
  function gamesRun(W, ev, rng) { const G = W.G, E = GM2.ev[ev], R = rng || Math.random; if (!G || !E || (G.res || {})[ev]) return null; const ent = ((G.ent || {})[ev]) || {}, out = [];
    const gauss = () => { let a = 0, b = 0; while (!a) a = R(); while (!b) b = R(); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b); };
    for (const [u, e] of Object.entries(ent)) { const n = W.A[u]; if (!n || n.cap == null) continue; const a = gSquad(G, u)[e.a]; if (!a) continue; { const cd = gCond(G, u, e.a, W.now); if (cd) { out.push({ u, name: n.name, col: n.color || '#8b98a5', a: a.name, ic: a.skin, f: a.f, tac: e.tac, sc: 0, dnf: 1, dns: cd.k, j: null }); continue; } } const T = GM2.tac[e.tac] || GM2.tac.steady, calm = 1 - Math.max(0, (a.st.nrv - 50)) / 160;
      const ex = gExpect(W, G, u, e.a, ev, e.tac), fell = R() < T.fall * calm, sc = fell ? 0 : ex + gauss() * T.sd * calm; out.push({ u, name: n.name, col: n.color || '#8b98a5', a: a.name, ic: a.skin, f: a.f, tac: e.tac, sc: Math.round(sc * 100) / 100, dnf: fell ? 1 : 0, j: E.kind === 'judge' && !fell ? [0, 1, 2, 3, 4].map(() => Math.max(4, Math.min(10, Math.round((4.5 + sc * .06 + gauss() * .18) * 10) / 10))) : null }); }
    // a full start list: invited independent athletes fill the field up to eight. They can win places (and medals), but their medals count for no nation.
    { const RI = gRng(gHash(String(G.id) + ev)), FL = ['Independent', 'Invited', 'Independent', 'Open entry'], need = Math.max(0, 8 - out.length);
      for (let k = 0; k < need; k++) { const f = RI() < .5; let nm = ''; for (let g = 0; g < 10 && (!nm || out.some(o => o.a.split(' ')[0] === nm.split(' ')[0])); g++) nm = `${(f ? GNAME.f : GNAME.m)[Math.floor(RI() * 24)]} ${GNAME.l[Math.floor(RI() * GNAME.l.length)]}`; const sc = 49 + RI() * 11 + gauss() * 4.5;
        out.push({ u: 'ind:' + k, ind: 1, name: FL[k % FL.length], col: '#6b7785', a: nm, ic: GSKIN[Math.floor(RI() * 5)], f, tac: 'steady', sc: Math.round(sc * 100) / 100, dnf: 0, j: E.kind === 'judge' ? [0, 1, 2, 3, 4].map(() => Math.max(4, Math.min(10, Math.round((4.5 + sc * .06 + gauss() * .18) * 10) / 10))) : null }); } }
    out.sort((x, y) => (x.dnf - y.dnf) || (y.sc - x.sc)); out.forEach((r, i) => { r.pos = r.dnf ? 0 : i + 1; r.disp = gDisp(ev, r); });
    G.res = G.res || {}; G.res[ev] = { t: W.now, rows: out.slice(0, 24), n: out.length }; W.gch = true;
    out.filter(r => !r.dnf).slice(0, 3).forEach((r, i) => { const n = r.ind ? null : W.A[r.u]; if (!n) return; n.medals = n.medals || { g: 0, s: 0, b: 0 }; n.medals['gsb'[i]]++; n.prestige = (n.prestige || 0) + GM2.med.prestige[i];
      W._src = `World Games: ${E.n} ${['gold', 'silver', 'bronze'][i]}`; applyEff(W, r.u, { boost: { ap: GM2.med.ap[i], h: 24 } }); W._src = ''; gainXP(W, r.u, GM2.med.xp[i]);
      note(W, r.u, 'event', `${['🥇', '🥈', '🥉'][i]} ${r.a} won ${['GOLD', 'silver', 'bronze'][i]} in the ${E.n} (${r.disp})! +${GM2.med.prestige[i]} prestige, +${GM2.med.ap[i]} approval for 24 hours, ${GM2.med.xp[i]} XP.`); touch(W, r.u);
      if (i === 0) { G.golds = G.golds || {}; if (!G.golds[r.u]) { G.golds[r.u] = 1; mysteryPrize(W, r.u, `your first gold of these Games (${E.n})`); } } });
    for (const r of out) if (!r.ind && (r.dnf || r.pos > 3)) { const n = W.A[r.u]; if (n && !n.ai) note(W, r.u, 'event', `${E.ic} ${E.n}: ${r.a} ${r.dnf ? 'crashed out going all out' : `finished ${ord(r.pos)} of ${out.length} (${r.disp})`}.`); }
    return G.res[ev]; }
  const ord = k => k + (k % 100 >= 11 && k % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][k % 10] || 'th');
  function gDisp(ev, r) { if (r.dns) return 'did not start (' + GK[r.dns][1].toLowerCase() + ')'; if (r.dnf) return ev === 'lift' ? 'no lift' : ev === 'robo' ? 'robot failed' : ev === 'arts' ? 'stage fright' : ev === 'shoot' ? 'rifle jammed' : ev === 'arch' ? 'bowstring snapped' : ev === 'gym' ? 'fell on the landing' : ev === 'jav' ? 'three fouls' : ev === 'cycle' ? 'crashed' : ev === 'row' ? 'caught a crab' : 'did not finish'; const s = r.sc;
    if (ev === 'shoot') return Math.min(654, 598 + (s - 50) * .9).toFixed(1) + ' pts'; if (ev === 'arch') return Math.round(Math.min(720, 628 + (s - 50) * 1.5)) + ' pts'; if (ev === 'jav') return (68 + (s - 50) * .42).toFixed(2) + ' m';
    if (ev === 'row') { const t = 418 - (s - 50) * .85; return `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`; } if (ev === 'cycle') { const t = Math.round(15300 - (s - 50) * 26); return `${Math.floor(t / 3600)}:${String(Math.floor(t % 3600 / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; }
    if (ev === 'sprint') return (10.9 - (s - 50) * .028).toFixed(2) + ' s'; if (ev === 'swim') { const t = 118 - (s - 50) * .32; return `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`; }
    if (ev === 'marathon') { const t = Math.round(8400 - (s - 50) * 22); return `${Math.floor(t / 3600)}:${String(Math.floor(t % 3600 / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; }
    if (ev === 'lift') return Math.round(260 + s * 2.4) + ' kg'; return (r.j ? r.j.reduce((a, b) => a + b, 0) : s / 2).toFixed(1) + ' points'; }
  function gTable(G) { const t = {}; for (const ev of gOrd(G)) { const R_ = (G.res || {})[ev]; if (!R_) continue; R_.rows.filter(r => !r.dnf).slice(0, 3).forEach((r, i) => { if (r.ind) return; const x = t[r.u] = t[r.u] || { u: r.u, name: r.name, g: 0, s: 0, b: 0, pts: 0 }; x['gsb'[i]]++; x.pts += GM2.med.pts[i]; }); }
    return Object.values(t).sort((a, b) => b.pts - a.pts || b.g - a.g || b.s - a.s || b.b - a.b); } /* Dec 8: bronzes are the last tiebreak; nations still level share the title */
  // MYSTERY PRIZES: winners of side events (World Games gold, world crisis heroes, first to a Space Race stage) get one secret bonus, drawn at random. Mostly flavour, never game-deciding.
  const MYST = ['crew', 'dtax', 'prod', 'cash', 'mood', 'spins', 'tech', 'xp'];
  function mysteryPrize(W, u, why, rng) { const n = W.A[u]; if (!n || n.ai) return ''; const R = rng || Math.random, k = MYST[Math.floor(R() * MYST.length)], ti = Math.max(1e6, taxIncome(W, u) || 0); let t = '';
    if (k === 'crew') { n.crew = Math.max(n.crew || 0, W.now) + 24 * HOUR; if (n.cd && n.cd.dev > W.now) n.cd.dev = W.now; t = 'a second construction crew for 24 hours. Province upgrades are ready twice as fast, starting now.'; }
    else if (k === 'dtax') { const h = R() < .5 ? 12 : 24; n.dtax = Math.max(n.dtax || 0, W.now) + h * HOUR; t = `double tax collections for ${h} hours. Every time you collect taxes you get twice as much.`; }
    else if (k === 'prod') { W._src = 'Mystery prize: production'; applyEff(W, u, { boost: { prod: 1.2, h: 24 } }); W._src = ''; t = '+20% production of food, oil, steel and goods for 24 hours.'; }
    else if (k === 'cash') { const v = Math.round(ti * 6 / 1e5) * 1e5; n.cash += v; t = `a cash bonus of ${money(v)} (6 tax collections).`; }
    else if (k === 'mood') { W._src = 'Mystery prize: celebration'; applyEff(W, u, { boost: { ap: 8, st: 5, h: 48 } }); W._src = ''; t = 'a national celebration: +8 approval and +5 stability for 48 hours.'; }
    else if (k === 'spins') { const bet = Math.round(Math.min(CASINO.maxAbs, Math.max(1e6, ti * .25)) / 1e5) * 1e5, f = n.fsp && n.fsp.n > 0 ? n.fsp : null; n.fsp = { n: (f ? f.n : 0) + 15, bet: f ? f.bet : bet }; t = `15 free spins at the World Casino (${money(f ? f.bet : bet)} each, all wins are yours).`; }
    else if (k === 'tech') { n.tech = (n.tech || 0) + 1; t = `a research breakthrough: tech level ${n.tech}.`; }
    else { gainXP(W, u, 250); t = '250 bonus XP.'; }
    note(W, u, 'event', `🎁 Mystery prize for ${why}: ${t}`); log(n, `Mystery prize for ${why}: ${t}`, W); touch(W, u); return t; }
  const GHOST = { pay: 10, prestige: 2, offerH: 4, leadH: 20, seenD: 2 }; // Dec 8: hosting the World Games
  function gamesEnd(W) {
    if (W.G && W.G.v2) { const G = W.G; G.over = W.now; G.cards = {}; G.results = {}; for (const ev of gOrd(G)) G.results[ev] = (((G.res || {})[ev] || {}).rows || []).filter(r => !r.dnf).slice(0, 3).map(r => ({ u: r.ind ? null : r.u, name: r.name, a: r.a, disp: r.disp }));
      const tb = gTable(G), ch = tb[0], same = x => ch && x.pts === ch.pts && x.g === ch.g && x.s === ch.s && x.b === ch.b, champs = ch ? tb.filter(x => same(x) && W.A[x.u]) : [], co = champs.length > 1;
      if (champs.length) { G.champ = { u: champs[0].u, name: W.A[champs[0].u].name, g: ch.g, s: ch.s, b: ch.b }; if (co) G.champs = champs.map(x => ({ u: x.u, name: W.A[x.u].name }));
        for (const x of champs) { W._src = 'World Games champion'; applyEff(W, x.u, { boost: { gdp: 1.03, h: 48 } }); W._src = ''; note(W, x.u, 'event', `🏆 You ${co ? 'shared first place on' : 'topped'} the medal table at the World Games (${ch.g} gold, ${ch.s} silver, ${ch.b} bronze)! +3% GDP for 48 hours from tourism.`); mysteryPrize(W, x.u, `${co ? 'sharing the top of' : 'topping'} the World Games medal table`); } }
      // the host city is paid for the visitors it drew: GHOST.pay tax collections and a little prestige
      if (G.host && W.A[G.host.u]) { const hn = W.A[G.host.u], v = Math.round(Math.max(1e6, taxIncome(W, G.host.u) || 0) * GHOST.pay / 1e5) * 1e5; hn.cash += v; hn.prestige = (hn.prestige || 0) + GHOST.prestige; hn.cnt = hn.cnt || {}; hn.cnt.ghost = (hn.cnt.ghost || 0) + 1; G.host.paid = v; touch(W, G.host.u);
        note(W, G.host.u, 'event', `🏟 The World Games in ${G.host.city || hn.name} are over. Visitors, tickets and sponsors brought in ${money(v)}, and hosting earned you ${GHOST.prestige} prestige.`); log(hn, `Hosting the World Games brought in ${money(v)}.`, W); }
      const nm = champs.map(x => W.A[x.u].name);
      G.table = tb.slice(0, 10); return `🏅 The World Games are over.${ch ? (champs.length ? ` ${co ? nm.slice(0, -1).join(', ') + ' and ' + nm[nm.length - 1] + ' share the top of' : nm[0] + ' tops'} the medal table with ${ch.g} gold, ${ch.s} silver and ${ch.b} bronze${co ? ' each' : ''}.` : ` ${ch.name} tops the medal table with ${ch.g} gold, ${ch.s} silver and ${ch.b} bronze.`) : ' No medals were won.'}${G.host && W.A[G.host.u] ? ` Thank you to our hosts, ${W.A[G.host.u].name}!` : ''}`; }
    const G = W.G; G.over = W.now; G.results = {}; const won = {};
    for (const [cat, C_] of Object.entries(GAMES.cats)) {
      const top = gamesRank(G, cat).filter(([v]) => W.A[v]).slice(0, 3); G.results[cat] = top.map(([v, p]) => ({ u: v, name: W.A[v].name, pts: p }));
      top.forEach(([v], i) => { const n = W.A[v]; n.medals = n.medals || { g: 0, s: 0, b: 0 }; n.medals['gsb'[i]]++; n.prestige = (n.prestige || 0) + GAMES.prestige[i]; won[v] = (won[v] || 0) + GAMES.prestige[i];
        W._src = `World Games: ${C_.n} ${['gold', 'silver', 'bronze'][i]}`; applyEff(W, v, { boost: { ap: GAMES.ap[i], h: 24 } }); W._src = ''; gainXP(W, v, GAMES.xp[i]); note(W, v, 'event', `${['🥇', '🥈', '🥉'][i]} ${['Gold', 'Silver', 'Bronze'][i]} in the ${C_.n}! +${num(GAMES.prestige[i])} prestige, +${GAMES.ap[i]} approval for 24 hours, ${num(GAMES.xp[i])} XP.`); touch(W, v); if (i === 0) mysteryPrize(W, v, `gold in the ${C_.n}`); });
    }
    const champ = Object.entries(won).sort((a, b) => b[1] - a[1])[0];
    if (champ) { G.champ = { u: champ[0], name: W.A[champ[0]].name }; W._src = 'World Games champion'; applyEff(W, champ[0], { boost: { gdp: 1.03, h: 48 } }); W._src = ''; note(W, champ[0], 'event', '🏆 You topped the medal table at the World Games! +3% GDP for 48 hours from tourism.'); mysteryPrize(W, champ[0], 'topping the World Games medal table'); }
    return `🏅 The World Games are over.${champ ? ` ${W.A[champ[0]].name} tops the medal table.` : ''} ${Object.entries(G.results).map(([c, r]) => `${GAMES.cats[c].n}: ${r[0] ? '🥇 ' + r[0].name : 'no entries'}`).join(' · ')}.`;
  }
  // ---------- natural disasters ----------
  // DISASTERS, second edition (Dec 5): nine kinds, matched to the land they strike, in five categories. The bigger the category, the more people lost, the more stability shaken,
  // the more food spoiled and the more building wrecked; the strongest also spill into the next province. The struck nation then picks one response within 3 hours.
  const disMag = (kind, cat) => kind === 'quake' ? 'magnitude ' + (5.6 + cat * .55).toFixed(1) : kind === 'tornado' ? 'EF' + cat : kind === 'volcano' ? 'VEI ' + (cat + 1) : 'category ' + cat;
  function disasterHit(W, u, h, kind, cat) {
    const n = W.A[u], K = DISASTER[kind]; if (!n || !K) return null; cat = Math.max(1, Math.min(5, Math.round(cat || 1))); const share = .01 + cat * .008, st = 2 + cat; let lost = Math.round(n.pop * share);
    if (tpOn(W)) { const tp = tpSync(W, u); if (tp && tp[h] != null) { const hit = Math.min(.7, share * 9); lost = Math.round(tp[h] * hit); tp[h] -= lost; } } // with people living in territories, only the struck territory loses them
    n.pop -= lost; n.stability = clamp(n.stability - st, 0, 100); n.res.food = Math.round((n.res.food || 0) * (1 - (kind === 'drought' ? .1 : .04) * cat)); const dl = devLvl(n, h), drop = cat >= 5 ? 2 : cat >= 3 ? 1 : 0; if (dl > 0 && drop) n.dev[h] = Math.max(0, dl - drop);
    const spill = []; if (cat >= 4 && ['quake', 'volcano', 'tsunami', 'storm', 'flood'].includes(kind)) for (const k of nbrs(+h)) { if (spill.length >= (cat >= 5 ? 2 : 1)) break; const o = W.OWN[k]; if (o && o.u === u && !o.cap) { const d2 = devLvl(n, k); if (d2 > 0) n.dev[k] = d2 - 1; spill.push(k); if (tpOn(W) && n.tp && n.tp[k] != null) { const l2 = Math.round(n.tp[k] * share * 4); n.tp[k] -= l2; n.pop -= l2; lost += l2; } } }
    const rec = { id: rid(), u, name: n.name, h, place: pname(h), kind, cat, mag: disMag(kind, cat), t: W.now, until: W.now + tq(W, (DISASTER.h + cat * 2) * HOUR), need: Math.round(Math.max(DISASTER.needMin, (n.gdp || 0) * DISASTER.needPct * (.6 + cat * .2)) / 1e5) * 1e5, got: 0, aid: {}, lost, st, devLost: dl > 0 ? Math.min(dl, drop) : 0, spill, resp: null, respBy: W.now + DISASTER.respH * HOUR, c: P[h] ? P[h].c : null };
    note(W, u, 'event', `${K.ic} ${/^[aeiou]/i.test(K.n) ? 'An' : 'A'} ${K.n.toLowerCase()} (${rec.mag}) struck ${pname(h)}: ${num(lost)} people lost, stability −${st}${rec.devLost ? `, and it was knocked back ${rec.devLost} development level${rec.devLost > 1 ? 's' : ''}` : ''}${spill.length ? `. It spread to ${spill.map(pname).join(' and ')}` : ''}. Choose how to respond on your Overview page within ${DISASTER.respH} hours.`);
    news(W, u, `${K.ic} ${/^[aeiou]/i.test(K.n) ? 'An' : 'A'} ${K.n.toLowerCase()} (${rec.mag}) has struck ${pname(h)} in ${n.name}.`); touch(W, u); return rec;
  }
  const DISRESP = { rescue: { n: 'Emergency services', ic: '🚑', d: 'Rescue teams and field hospitals. 40% of the people lost are saved, and stability +2.', costGdp: .004 },
    army: { n: 'Send in the army', ic: '🪖', d: 'Soldiers clear the rubble and rebuild. Development lost here comes back now, 20% of the people are saved and stability +3. Uses 5% of your food and oil.' },
    appeal: { n: 'International appeal', ic: '🌍', d: 'Ask the world for help. The appeal grows by half, helpers earn half as much prestige again, and if it is fully funded three quarters of your losses come back instead of half.' } };
  function disRespond(W, u, id, opt) { const n = W.A[u], d = (W.DIS || []).find(x => x.id === String(id)); if (!n || !d || d.u !== u) fail('That disaster is not yours.'); if (d.resp) fail('You have already responded.'); if (W.now > (d.respBy || 0)) fail('The time to respond has passed.'); const R = DISRESP[opt]; if (!R) fail('Pick a response.');
    let msg = '';
    if (opt === 'rescue') { const cost = Math.round(Math.max(1e6, (n.gdp || 0) * R.costGdp * d.cat) / 1e5) * 1e5; if ((n.cash || 0) < cost) fail(`Emergency services for a disaster this size cost ${money(cost)}.`); n.cash -= cost; const back = Math.round(d.lost * .4); n.pop += back; if (tpOn(W) && n.tp && n.tp[d.h] != null) n.tp[d.h] += back; d.saved = back; n.stability = clamp(n.stability + 2, 0, 100); msg = `🚑 Emergency services saved ${num(back)} people (${money(cost)}).`; }
    else if (opt === 'army') { n.res.food = Math.round((n.res.food || 0) * .95); n.res.oil = Math.round((n.res.oil || 0) * .95); const back = Math.round(d.lost * .2); n.pop += back; if (tpOn(W) && n.tp && n.tp[d.h] != null) n.tp[d.h] += back; d.saved = back; n.stability = clamp(n.stability + 3, 0, 100); let rb = 0; if (d.devLost && W.OWN[d.h] && W.OWN[d.h].u === u) { n.dev = n.dev || {}; n.dev[d.h] = Math.min(4, devLvl(n, d.h) + d.devLost); rb = d.devLost; } msg = `🪖 The army is in ${d.place}: ${num(back)} people saved${rb ? `, ${rb} development level${rb > 1 ? 's' : ''} rebuilt` : ''}.`; }
    else { d.need = Math.round(d.need * 1.5 / 1e5) * 1e5; d.appeal = 1; news(W, u, `🌍 ${n.name} has launched an international appeal after the ${DISASTER[d.kind].n.toLowerCase()} in ${d.place}.`); msg = '🌍 Your appeal has gone out to the world.'; }
    d.resp = opt; W.disch = true; touch(W, u); return { msg }; }

  function relief(W, u, id, amt) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); const d = (W.DIS || []).find(x => x.id === String(id) && x.until > W.now); if (!d) fail('That disaster appeal has closed.');
    if (d.u === u) fail('You cannot send relief to yourself.'); const v = W.A[d.u]; if (!v) fail('That nation no longer exists.'); if (atWar(W, u, d.u)) fail(`You are at war with ${v.name}.`);
    const a = Math.floor(Number(amt)); if (!(a >= DISASTER.minGive)) fail(`Send at least ${money(DISASTER.minGive)}.`); if (a > n.cash) fail('You do not have that much money.');
    const before = d.aid[u] || 0, pm = d.appeal ? 1.5 : 1, pr0 = Math.min(3 * pm, Math.floor(before / d.need * 8) / 2 * pm), pr1 = Math.min(3 * pm, Math.floor((before + a) / d.need * 8) / 2 * pm);
    const counts = Math.max(0, Math.min(a, (d.need || 0) - (d.got || 0))); n.cash -= a; v.cash += a; d.aid[u] = before + a; d.got += a; W.disch = true; if (counts > 0) { seasonBump(W, n, 'relief', counts); n.tally = n.tally || {}; n.tally.aidV = (n.tally.aidV || 0) + counts; } /* only relief up to what the disaster needs counts for the season */ if (pr1 > pr0) n.prestige = Math.round(((n.prestige || 0) + pr1 - pr0) * 10) / 10;
    // every 20% of the appeal you fund lowers your aggression by 1 (up to −5 for funding all of it)
    const ag0 = Math.min(5, Math.floor(before / d.need * 5 + 1e-9)), ag1 = Math.min(5, Math.floor((before + a) / d.need * 5 + 1e-9)), agD = ag1 - ag0; if (agD > 0) n.aggr = Math.max(0, (n.aggr || 0) - agD);
    if (!before) n.approval = clamp(n.approval + 1, 0, 100); xpOnce(W, u, 'rel_' + d.id, 30 * MIN, Math.min(30, 3 + Math.round(a / 1e7)));
    note(W, d.u, 'diplo', `${n.name} sent ${moneyS(a)} in disaster relief for ${d.place}.`); log(v, `${n.name} sent ${money(a)} in disaster relief.`, W); touch(W, d.u);
    if (!d.done && d.got >= d.need) { d.done = W.now; v.pop += Math.round(d.lost * (d.appeal ? .75 : .5)); v.stability = clamp(v.stability + 5, 0, 100); news(W, d.u, `The world rallied behind ${v.name}: relief for ${d.place} is fully funded.`); for (const x of Object.keys(d.aid)) if (W.A[x]) note(W, x, 'diplo', `Relief for ${d.place} is fully funded. Thank you!`); }
    touch(W, u); return { msg: `${moneyS(a)} of relief sent to ${v.name}.${pr1 > pr0 ? ` +${num(pr1 - pr0)} prestige.` : ''}${agD > 0 ? ` Aggression −${agD}.` : ''}` };
  }
  // ---------- world crises ----------
  const crisisOn = W => !!(W.CR && W.CR.key && CRISES[W.CR.key] && !W.CR.over && W.now < W.CR.end);
  const crisisGoal = (W, diff) => { let g = 0; for (const n of Object.values(W.A)) g += n.gdp || 0; return Math.round(Math.max(CRISIS.minGoal, g * (CRISIS.diff[diff] || CRISIS.diff.normal)) / 1e6) * 1e6; };
  const crisisRank = cr => Object.entries(cr.contrib || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  function crisisGive(W, u, amt, label) { const cr = W.CR, n = W.A[u]; cr.contrib[u] = (cr.contrib[u] || 0) + amt; if (cr.key !== 'boss') cr.pool = (cr.pool || 0) + amt; W.crch = true; if (n && n.ai) cr.botPool = (cr.botPool || 0) + amt; }
  function crisisCmd(W, u, op, amt, rng) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!crisisOn(W)) fail('There is no world crisis right now.');
    const cr = W.CR, K = CRISES[cr.key], ch = (cr.choice = cr.choice || {})[u]; cr.contrib = cr.contrib || {};
    if (op === 'exploit') {
      if (ch) fail(ch === 'coop' ? 'You already chose to cooperate.' : 'You already chose to exploit this crisis.');
      cr.choice[u] = 'exploit'; n.aggr = clamp((n.aggr || 0) + CRISIS.exploitAggr * aggrScale(W, u) * .75, 0, 100); let msg;
      if (cr.key === 'aliens') { if (rng() < .4) { n.tech += 2; msg = `Your secret team seized alien technology: +2 tech levels (now ${n.tech}).`; news(W, u, `${n.name} secretly seized technology from the alien probe.`); }
        else { const loss = Math.round((n.cash || 0) * .02); n.cash -= loss; msg = `The secret mission failed and cost ${money(loss)}.`; news(W, u, `${n.name} was caught trying to seize the alien probe for itself.`); } }
      else { const gain = Math.round((n.gdp || 0) * CRISIS.exploitGdp); n.cash += gain; msg = `${K.exploit}: ${money(gain)} earned.`;
        news(W, u, { pandemic: `${n.name} is profiteering from the pandemic by hoarding medicine.`, asteroid: `${n.name} is selling doomsday bunkers instead of helping to stop the asteroid.`, boss: `${n.name} is selling weapons to the Rising Power.` }[cr.key] || `${n.name} is exploiting the crisis.`);
        if (cr.key === 'boss' && cr.boss && W.A[cr.boss]) { const B_ = W.A[cr.boss]; B_.troops = Math.round((B_.troops || 0) * 1.03); touch(W, cr.boss); } }
      W.crch = true; log(n, msg, W); touch(W, u); return { msg };
    }
    if (op === 'coop' || op === 'give') {
      if (ch === 'exploit') fail('You chose to exploit this crisis and cannot join the world effort now.');
      if (!ch) { cr.choice[u] = 'coop'; W.crch = true; news(W, u, `${n.name} joined the world effort against ${K.n}.`); gainXP(W, u, 10); }
      if (op === 'coop' && amt == null) { touch(W, u); return { msg: 'You joined the world effort. Every contribution counts.' }; }
      const a = Math.floor(Number(amt)); if (!(a >= CRISIS.minGive)) fail(`Contribute at least ${money(CRISIS.minGive)}.`); if (a > n.cash) fail('You do not have that much money.');
      n.cash -= a; crisisGive(W, u, a); xpOnce(W, u, 'crisis', 30 * MIN, Math.min(40, 2 + Math.round(a / 2e7))); log(n, `Contributed ${money(a)} to the world effort against ${K.n}.`, W); touch(W, u);
      return { msg: `${moneyS(a)} contributed. ${cr.key === 'boss' ? 'The coalition thanks you.' : `The world effort is at ${Math.min(100, Math.floor((cr.pool || 0) / cr.goal * 100))}%.`}` };
    }
    fail('Unknown action.');
  }
  // fighting the Rising Power during its crisis counts as a contribution: $25,000 per enemy soldier lost, $50M for every province taken
  function crisisHit(W, u, b, v) {
    if (!crisisOn(W) || W.CR.key !== 'boss' || !b || !v || v !== W.CR.boss) return; const cr = W.CR; cr.choice = cr.choice || {}; cr.contrib = cr.contrib || {};
    if (cr.choice[u] === 'exploit') return; if (!cr.choice[u]) cr.choice[u] = 'coop';
    crisisGive(W, u, Math.round((b.lossD || 0) * 25000 + (b.win || b.conquered ? 5e7 : 0)));
  }
  // the crisis ends: rewards or disaster. Returns a summary line for the world.
  function crisisEnd(W, ok, rng) {
    const cr = W.CR, K = CRISES[cr.key]; cr.over = W.now; cr.ok = !!ok; const top = crisisRank(cr).filter(([v]) => W.A[v] && cr.choice[v] !== 'exploit').slice(0, 3); cr.top = top.map(([v, a]) => ({ u: v, name: W.A[v].name, amt: a }));
    const coop = Object.keys(cr.choice || {}).filter(v => W.A[v] && cr.choice[v] === 'coop'), expl = Object.keys(cr.choice || {}).filter(v => W.A[v] && cr.choice[v] === 'exploit');
    const boost = (v, b) => applyEff(W, v, { boost: b });
    if (ok) {
      for (const v of coop) { const n = W.A[v]; if (!(cr.contrib[v] > 0)) continue; gainXP(W, v, 50); boost(v, { gdp: 1.03, ap: 3, h: 24 }); if (cr.key === 'aliens') n.tech += 1; note(W, v, 'event', `${K.ic} ${K.win} Thank you for contributing: +3% GDP and +3 approval for 24 hours${cr.key === 'aliens' ? ', and +1 tech level' : ''}.`); touch(W, v); }
      top.forEach(([v, a], i) => { const n = W.A[v]; const back = Math.round(a * [.5, .35, .25][i]); n.cash += back; gainXP(W, v, [300, 200, 120][i]); if (cr.key === 'aliens') n.tech += 1; achGrant(W, v, 'hero');
        boost(v, { tax: 1.08, st: 4, h: 48 }); note(W, v, 'event', `🏅 You were the #${i + 1} contributor to the world effort against ${K.n}! Reward: ${money(back)} back, ${num([300, 200, 120][i])} XP, +8% tax revenue and +4 stability for 48 hours${cr.key === 'aliens' ? ', and another tech level' : ''}.`); touch(W, v); mysteryPrize(W, v, `being a hero of the fight against ${K.n}`, rng); });
      for (const v of expl) { const n = W.A[v]; n.approval = clamp(n.approval - 6, 0, 100); n.stability = clamp(n.stability - 4, 0, 100); note(W, v, 'event', `The world beat ${K.n} without you. Your people are ashamed: approval −6, stability −4.`); touch(W, v); }
      return `${K.ic} ${K.win}${top.length ? ` Heroes of the world: ${top.map(([v], i) => `${i + 1}. ${W.A[v].name}`).join(', ')}.` : ''}`;
    }
    let extra = '';
    if (cr.key === 'pandemic') for (const [v, n] of Object.entries(W.A)) { const half = cr.choice[v] === 'exploit'; n.pop = Math.round(n.pop * (half ? .98 : .96)); boost(v, { gdp: half ? .96 : .92, h: 24 }); touch(W, v); }
    else if (cr.key === 'asteroid') {
      const ids = Object.keys(W.A).filter(v => hexesOf(W, v).length); const v = ids.length ? ids[Math.floor(rng() * ids.length)] : null;
      if (v) { const n = W.A[v], hs = hexesOf(W, v).filter(h => h != n.cap), h = hs.length ? hs[Math.floor(rng() * hs.length)] : n.cap; n.pop = Math.round(n.pop * .85); n.infra = Math.max(0, (n.infra || 0) - 2); n.stability = clamp(n.stability - 10, 0, 100); W.impact = h; extra = ` It struck ${pname(h)} in ${n.name}.`; note(W, v, 'event', `☄️ The asteroid struck ${pname(h)}! 15% of your population was lost, infrastructure −2, stability −10.`); }
      for (const [x, n] of Object.entries(W.A)) { if (cr.choice[x] !== 'exploit') boost(x, { gdp: .9, h: 24 }); touch(W, x); }
    }
    else if (cr.key === 'boss' && cr.boss && W.A[cr.boss]) { const B_ = W.A[cr.boss]; B_.troops = Math.round((B_.troops || 0) * 1.3); touch(W, cr.boss); extra = ' Its army grew 30% stronger.'; }
    for (const v of coop) if (cr.contrib[v] > 0) { gainXP(W, v, 25); note(W, v, 'event', `${K.ic} ${K.lose} You tried: +25 XP for your contribution.`); }
    return `${K.ic} ${K.lose}${extra}`;
  }
  // ---------- world wonders, grand projects, prestige units, war costs, cosmetics ----------
  const uwOwner = (W, k) => Object.keys(W.A).find(v => W.A[v] && W.A[v].uwon && W.A[v].uwon[k]) || null;
  const uwStage = () => Math.round(UW.stageH * (NOADM ? .5 : 1) * HOUR);
  function uwonder(W, u, k, abandon) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!has(UWONDERS, k)) fail('Unknown wonder.'); const Wd = UWONDERS[k]; n.uw = n.uw || {};
    if (abandon) { const pr = n.uw[k]; if (!pr) fail('You are not building that.'); const back = Math.floor(pr.spent * UW.refund); n.cash += back; delete n.uw[k]; log(n, `Abandoned the ${Wd.n}: ${money(back)} recovered.`, W); touch(W, u); return { msg: `${Wd.n} abandoned. ${money(back)} (half of what you spent) is back in your treasury.` }; }
    if (rankOf(n.xp) < UW.rank) fail(`World Wonders need the rank of ${RANKS[UW.rank][1]}.`);
    const own = uwOwner(W, k); if (own) fail(own === u ? `You already own the ${Wd.n}.` : `${W.A[own].name} already owns the ${Wd.n}. There is only one in the world.`);
    const busy = Object.keys(n.uw).find(x => x !== k && UWONDERS[x]); if (busy) fail(`You are already building the ${UWONDERS[busy].n}. One World Wonder at a time.`);
    const pr = n.uw[k]; if (pr && pr.next > W.now) fail(`Stage ${pr.stage} is still being built: next stage in ${fmtT(pr.next - W.now)}.`);
    const cost = Math.round(Wd.cost / UW.stages); if (n.cash < cost) fail(`Each stage of the ${Wd.n} costs ${money(cost)}.`);
    n.cash -= cost; const P_ = n.uw[k] = pr || { stage: 0, spent: 0, t: W.now }; P_.stage++; P_.spent += cost; P_.next = W.now + tq(W, uwStage()); gainXP(W, u, 50 * softX(Wd.fx));
    if (P_.stage === 1) { news(W, u, `${n.name} has begun building the ${Wd.n}, a World Wonder only one nation can own.`); for (const v of Object.keys(W.A)) if (v !== u && W.A[v].uw && W.A[v].uw[k]) { note(W, v, 'economy', `🏁 ${n.name} is racing you for the ${Wd.n}!`); touch(W, v); } }
    if (P_.stage >= UW.stages) {
      delete n.uw[k]; n.uwon = { ...(n.uwon || {}), [k]: W.now }; gainXP(W, u, 500 * softX(Wd.fx));
      news(W, u, `🏆 ${n.name} completed the ${Wd.n}, the only one in the world.`); (W.cine = W.cine || []).push({ k: 'wonder', a: n.name, x: Wd.n, h: n.cap, only: 1 });
      for (const v of Object.keys(W.A)) { const o = W.A[v]; if (v !== u && o.uw && o.uw[k]) { const back = Math.floor(o.uw[k].spent * UW.refund); o.cash += back; delete o.uw[k]; note(W, v, 'economy', `${n.name} finished the ${Wd.n} first. Your construction stops and ${money(back)}, half of what you spent, comes back to your treasury.`); touch(W, v); } }
      note(W, u, 'economy', `${Wd.ic} The ${Wd.n} is yours, and only yours: ${Wd.d}`); touch(W, u); return { msg: `${Wd.ic} The ${Wd.n} is complete and yours alone: ${Wd.d}` };
    }
    touch(W, u); return { msg: `Stage ${P_.stage} of ${UW.stages} of the ${Wd.n} built. Next stage in ${fmtT(uwStage())}.` };
  }
  function grand(W, u, k) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!has(GRAND, k)) fail('Unknown project.'); const G = GRAND[k]; n.gp = n.gp || {}; n.gpdone = n.gpdone || {}; n.gpfail = n.gpfail || {};
    if (n.gpdone[k]) fail(`Your ${G.n} already succeeded.`);
    if (n.gp[k]) fail(`The ${G.n} is under way: the result comes in ${fmtT(n.gp[k].until - W.now)}.`);
    if (Object.keys(n.gp).length) fail('Your scientists can run one grand project at a time.');
    if ((n.gpfail[k] || 0) > W.now) fail(`After the last failure your scientists need ${fmtT(n.gpfail[k] - W.now)} before trying again.`);
    { const rk_ = G.rk != null ? G.rk : GRANDC.rank; if (rankOf(n.xp) < rk_) fail(`The ${G.n} needs the rank of ${RANKS[rk_][1]}.`); }
    if (n.cash < G.cost) fail(`The ${G.n} costs ${money(G.cost)}.`);
    n.cash -= G.cost; const h = G.h * (NOADM ? .5 : 1); n.gp[k] = { until: W.now + tq(W, h * HOUR), spent: G.cost, t: W.now };
    const pc = Math.round(grandP(n, k) * 100); n.gp[k].p = grandP(n, k); news(W, u, `${G.ic} ${n.name} has launched the ${G.n}. Its chance of success: ${pc}%.`); gainXP(W, u, 40 * softX(G.fx)); touch(W, u);
    return { msg: `${G.ic} The ${G.n} is under way. The result comes in ${fmtT(h * HOUR)}: a ${pc}% chance of success.` };
  }
  function grandResolve(W, u, rng) {
    const n = W.A[u]; let ch = false;
    for (const [k, g] of Object.entries(n.gp || {})) { if (g.until > W.now) continue; delete n.gp[k]; ch = true; const G = GRAND[k]; if (!G) continue;
      if ((rng || Math.random)() < (g.p || grandP(n, k))) { n.gpdone = { ...(n.gpdone || {}), [k]: W.now }; if (n.gpn) delete n.gpn[k]; n.prestige = (n.prestige || 0) + G.pr; gainXP(W, u, 200 * softX(G.fx)); news(W, u, `${G.ic} Success! ${n.name}'s ${G.n} worked.`); note(W, u, 'economy', `${G.ic} Your ${G.n} succeeded! +${num(G.pr)} prestige, and ${G.d.charAt(0).toLowerCase() + G.d.slice(1)}`); }
      else { n.gpfail = n.gpfail || {}; n.gpfail[k] = W.now + tq(W, GRANDC.failCdH * HOUR); n.gpn = { ...(n.gpn || {}), [k]: ((n.gpn || {})[k] || 0) + 1 }; const nx = Math.round(grandP(n, k) * 100); n.approval = clamp(n.approval - GRANDC.failAp, 0, 100); news(W, u, `💥 ${n.name}'s ${G.n} failed. ${money(g.spent)} went up in smoke.`); note(W, u, 'economy', `💥 Your ${G.n} failed. The ${money(g.spent)} is gone and approval fell by ${GRANDC.failAp}. You can try again in ${GRANDC.failCdH} hours, and your scientists learned from it: the next attempt has a ${nx}% chance.`); } }
    if (ch) touch(W, u); return ch;
  }
  function prestigeUnit(W, u, k, sell) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!has(PUNITS, k)) fail('Unknown unit.'); const U = PUNITS[k]; n.pu = n.pu || {};
    if (sell) { if (!n.pu[k]) fail(`You have no ${U.n}.`); n.pu[k]--; if (!n.pu[k]) delete n.pu[k]; const back = Math.floor(U.cost * .25); n.cash += back; log(n, `Decommissioned a ${U.n}: ${money(back)} recovered.`, W); touch(W, u); return { msg: `${U.n} decommissioned. ${money(back)} recovered, and its upkeep stops.` }; }
    if ((n.tech || 0) < U.tech) fail(`The ${U.n} needs tech level ${U.tech}.`);
    if ((n.pu[k] || 0) >= U.max) fail(`You can have at most ${U.max} of these.`);
    if (n.cash < U.cost || (n.res.steel || 0) < U.steel || (n.res.oil || 0) < U.oil) fail(`A ${U.n} costs ${money(U.cost)}, ${num(U.steel)} steel and ${num(U.oil)} oil.`);
    n.cash -= U.cost; n.res.steel -= U.steel; n.res.oil -= U.oil; n.pu[k] = (n.pu[k] || 0) + 1; gainXP(W, u, 60);
    news(W, u, `${U.ic} ${n.name} commissioned a ${U.n}.`); touch(W, u);
    return { msg: `${U.ic} ${U.n} commissioned: ${U.d} Upkeep is ${money(U.up)} every hour.` };
  }
  const puUpkeepH = (W, n) => Math.round(Object.entries((n && n.pu) || {}).reduce((a, [k, c]) => a + (PUNITS[k] ? PUNITS[k].up * c : 0), 0) * ((W && W.m && W.m.upkeep) || 1));
  const warCostH = (W, u) => { const n = W.A[u]; if (!n || n.ai) return 0; let t = 0; const c = Math.min(WARCOST.base + (n.troops || 0) * WARCOST.troop + (n.ships || 0) * WARCOST.ship + (n.air || 0) * WARCOST.air, Math.max(WARCOST.floor, (n.gdp || 0) * WARCOST.gdpCap));
    for (const v of wars(W, u)) if (!(W.A[v] && W.A[v].ai && W.A[v].ai.boss)) t += ((R(W, u, v).war || 0) >= (R(W, v, u).war || 0) ? c : c * WARCOST.defender) * ((R(W, u, v).brk || 0) > W.now ? TREATY_BREAK.x : 1); return Math.round(t); };
  function cosmetic(W, u, slot, k) {
    const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!has(COSMETICS, slot)) fail('Unknown item.'); n.cos = n.cos || {}; n.cosOwn = n.cosOwn || {}; const C_ = COSMETICS[slot];
    if (k == null || k === '') { delete n.cos[slot]; touch(W, u); return { msg: `${C_.n} hidden. You still own it and can show it again for free.` }; }
    if (!has(C_.items, k)) fail('Unknown item.'); const it = C_.items[k], own = n.cosOwn[slot] || [];
    if (!own.includes(k)) { if (n.cash < it.cost) fail(`${it.n} costs ${money(it.cost)}.`); n.cash -= it.cost; n.cosOwn[slot] = [...own, k]; if (slot === 'mon') news(W, u, `${it.ic} ${n.name} unveiled a ${it.n} in its capital.`); }
    n.cos[slot] = k; touch(W, u); return { msg: own.includes(k) ? `${it.n} is on show again.` : `${it.n} bought and on show for everyone.` };
  }
  function exec0(W, u, cmd, rng) {
    const c = cmd || {};
    switch (c.c) {
      case 'found': return found(W, u, c, rng);
      case 'act': return act(W, u, String(c.k), c.arg, rng);
      case 'decide': return decide(W, u, String(c.id), c.o, rng);
      case 'joint': return jointSet(W, u, c.share);
      case 'basing': return basingSet(W, u, String(c.v), !!c.on);
      case 'station': return csgSet(W, u, c.v ? String(c.v) : '');
      case 'vacation': return vacation(W, u, c);
      case 'autodec': return autoDec(W, u, c);
      case 'attack': return attack(W, u, c.h, c.x, c.air, rng, !!c.vassal, ['armor', 'para', 'landing'].includes(c.mode) ? c.mode : 'inf');
      case 'strike': return strike(W, u, String(c.v), String(c.kind), String(c.target), c.n, rng, c.h);
      case 'nuke': return buildNuke(W, u);
      case 'ntest': return nukeTest(W, u, rng, c.delay);
      case 'warhead': return buildWarhead(W, u);
      case 'law': return setLaw(W, u, String(c.k), !!c.on);
      case 'wonder': return wonder(W, u, String(c.k), !!c.abandon);
      case 'exped': return c.op === 'jinv' ? jtInvite(W, u, String(c.v)) : c.op === 'join' ? jtJoin(W, u, String(c.u), rng, c.role) : c.op === 'role' ? jtRoleCmd(W, u, String(c.r)) : c.op === 'jopen' ? jtOpen(W, u) : c.op === 'lastcall' ? jtLastCall(W, u) : c.op === 'jno' ? jtNo(W, u, String(c.u)) : c.op === 'ctclaim' ? ctClaim(W, u, c.i) : c.op === 'emote' ? jtEmote(W, u, String(c.e)) : c.op === 'pchat' ? jtChat(W, u, c.x) : c.op === 'pick' ? expedPick(W, u, String(c.v), rng, c.nx) : c.op === 'skill' ? expedSkill(W, u, c.s) : c.op === 'rival' ? expedRival(W, u, String(c.v), rng) : expedition(W, u, String(c.k), String(c.risk || ''), rng, { lead: c.lead, gear: c.gear, v2: !!c.v2, inv: Array.isArray(c.inv) ? c.inv : null, role: c.role, open: !!c.open, tzo: c.tzo });
      case 'camp': return campAttack(W, u, c.h, c.X, rng);
      case 'pirate': return pirHunt(W, u, String(c.id), c.S, rng);
      case 'wargame': return wargame(W, u, c);
      case 'mission': return c.op === 'swap' ? swapMission(W, u, c.i) : claimMission(W, u, c.i);
      case 'offer': return offer(W, u, String(c.v), c.give, c.want);
      case 'release': return releaseProv(W, u, c.h);
      case 'offerok': return answerOffer(W, u, String(c.id), true);
      case 'offerno': return answerOffer(W, u, String(c.id), false);
      case 'offercancel': return cancelOffer(W, u, String(c.id));
      case 'flag': return setFlag(W, u, c.flag, c.motto);
      case 'look': { const n = W.A[u]; if (!n) fail('Found a nation first.'); const pt = Math.floor(+c.port), an = Math.floor(+c.anthem); if (pt >= 0 && pt <= 8) n.port = pt; if (an >= 0 && an <= 6) n.anthem = an; touch(W, u); return { msg: 'Portrait and anthem saved.' }; } // Dec 5: a leader portrait style and a short national theme, shown on the profile
      case 'dirty': return dirtyBomb(W, u, c.v, rng);
      case 'heavy': return heavy(W, u, String(c.v), String(c.k), rng, c.h, c.mode ? String(c.mode) : '');
      case 'office': return buildOffice(W, u);
      case 'independence': return independence(W, u);
      case 'freevassal': return freeVassal(W, u, String(c.v));
      case 'color': return setColor(W, u, c.color);
      case 'animal': return setAnimal(W, u, c.animal);
      case 'launch': return launchNuke(W, u, String(c.v), c.h, rng);
      case 'madtarget': { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!n.nuke) fail('You need a nuclear program first.'); if (c.h == null || c.h === '') { delete n.madH; touch(W, u); return { msg: 'Fire-back target cleared: your warhead will aim at whoever nukes you.' }; }
        const h = Number(c.h), o = owner(W, h); if (!Number.isInteger(h) || !P[h]) fail('Unknown province.'); if (o === u) fail('Pick a province that belongs to another nation.'); if (!o || !W.A[o]) fail('Nobody owns that province.'); if (W.A[o].ai && W.A[o].ai.boss) fail('The Rising Power cannot be a fire-back target.'); if (friendOf(W, u, o)) fail(`${W.A[o].name} is your ally or in your alliance. Pick a province of another nation.`);
        n.madH = h; touch(W, u); return { msg: `Fire-back target set: ${pname(h)} in ${W.A[o].name}. If you are ever nuked, your fire-back missile goes there and you go to war with ${W.A[o].name} if you are not already.` }; }
      case 'autofire': { const n = W.A[u]; if (!n) fail('Found a nation first.'); n.autoFire = !!c.on; touch(W, u); return { msg: n.autoFire ? 'Automatic fire-back is on: if you are nuked while your warhead is armed, it fires back at the attacker\'s biggest city outside their Golden Dome (or their capital if the dome covers everything).' : 'Automatic fire-back is off: your warhead stays put if you are nuked, and you decide whether to launch.' }; }
      case 'dome': return buildDome(W, u);
      case 'mun': return makeMun(W, u, c.q);
      case 'dip': return dip(W, u, String(c.kind), String(c.v), c.terms);
      case 'aid': return aid(W, u, String(c.v), c.amt || {});
      case 'market': return market(W, u, String(c.r), c.q, !!c.buy, !!c.emer);
      case 'autobuy': return setAutoBuy(W, u, c);
      case 'xcontract': return setXc(W, u, c);
      case 'zone': return zoneSet(W, u, c.h, c.k);
      case 'festival': return festival(W, u);
      case 'convoy': return convoySet(W, u, c);
      case 'tax': return setTax(W, u, c.t);
      case 'budget': return setBudget(W, u, c.b || {});
      case 'bonds': return bonds(W, u, c.amt, !!c.repay);
      case 'gov': return setGov(W, u, String(c.g));
      case 'covert': return covert(W, u, String(c.op), String(c.v), rng);
      case 'casino': return casino(W, u, c, rng);
      case 'outpost': return c.op === 'up' ? upOutpost(W, u, c.h) : buildOutpost(W, u, c.h);
      case 'outpostrm': return dropOutpost(W, u, Number(c.h));
      case 'bloc': return blocCmd(W, u, String(c.op || ''), c);
      case 'uwonder': return uwonder(W, u, String(c.k), !!c.abandon);
      case 'grand': return grand(W, u, String(c.k));
      case 'legend': { const n = W.A[u]; if (!n) fail('Found a nation first.'); n.lg = n.lg || {}; const L = legendLvl(n);
        if (c.op === 'reset') { if (!legendUsed(n)) fail('You have no perk points spent yet.'); if ((n.lgT || 0) > W.now) fail(`You can choose your perks again in ${fmtT(n.lgT - W.now)}.`); n.lg = {}; n.lgT = W.now + LEGEND.respecH * HOUR; touch(W, u); return { msg: 'Your perk points are free to spend again.' }; }
        const k = String(c.k || ''); if (!has(LEGEND.perks, k)) fail('Unknown perk.'); if (L < 1) fail(`Legend levels start at ${num(LEGEND.from)} XP (the rank of World Power), with one every ${num(LEGEND.per)} XP after that.`);
        if (legendUsed(n) >= L) fail(`All your points are spent. Your next Legend level comes at ${num(LEGEND.from + (L + 1) * LEGEND.per)} XP.`); if (legendPts(n, k) >= LEGEND.max) fail(`${LEGEND.perks[k].n} is already at its maximum of ${LEGEND.max} points.`);
        n.lg[k] = legendPts(n, k) + 1; touch(W, u); const P_ = LEGEND.perks[k]; return { msg: `${P_.ic} ${P_.n} is now ${n.lg[k]} of ${LEGEND.max}: ${P_.fmt(legendF(n, k))}.` }; }
      case 'oplock': { const n = W.A[u]; if (!n) fail('Found a nation first.'); const ks = new Set(ACTS.map(x => x.k)); n.oplk = [...new Set((Array.isArray(c.ks) ? c.ks : []).map(String))].filter(k => ks.has(k)).slice(0, 40); if (Array.isArray(n.opl)) delete n.opl; touch(W, u); return { msg: '' }; } // the operations a player locked out of Run all, kept with the account so every device uses them
      case 'pu': return prestigeUnit(W, u, String(c.k), !!c.sell);
      case 'cosmetic': return cosmetic(W, u, String(c.slot), c.k == null ? null : String(c.k));
      case 'crisis': return crisisCmd(W, u, String(c.op || ''), c.amt, rng);
      case 'develop': return develop(W, u, c.h);
      case 'spec': return specUp(W, u, c.h);
      case 'movecap': return moveCap(W, u, c.h, c.name);
      case 'disarm': return decommission(W, u);
      case 'domeup': return domeUp(W, u);
      case 'domefix': return domeFix(W, u);
      case 'upg': return c.g === 'deep' ? storeDeepCmd(W, u, !!c.down) : upgrade(W, u, String(c.g), String(c.k));
      case 'program': return infraStart(W, u, String(c.k));
      case 'route': return routeSet(W, u, String(c.v), !!c.off, c.mode ? String(c.mode) : '');
      case 'refine': return refineSet(W, u, String(c.k), !!c.on);
      case 'reserve': return reserve(W, u, String(c.a));
      case 'standby': return standby(W, u, String(c.op || ''), String(c.k || ''), c.q);
      case 'games': return W.G && W.G.v2 ? gamesAct(W, u, c) : gamesCmd(W, u, String(c.cat || ''), c.amt);
      case 'relief': return relief(W, u, c.id, c.amt);
      case 'disresp': return disRespond(W, u, c.id, String(c.opt || ''));
      case 'border': return borderSet(W, u, String(c.p || ''));
      case 'panpol': return panPolicy(W, u, String(c.p || ''));
      case 'vaxfund': return vaxFund(W, u);
      case 'vaxbuy': return vaxBuy(W, u);
      case 'accord': return accordSet(W, u, !!c.on);
      case 'green': return greenUp(W, u);
      case 'carbon': return carbonGive(W, u, c.amt);
      case 'curname': return curRename(W, u, c.nm);
      case 'curcoin': return curCoin(W, u, c.coin);
      case 'guide': return guideClaim(W, u, String(c.k || ''));
      case 'hideguide': { const n = W.A[u]; if (n) { n.hideGuide = true; touch(W, u); } return { msg: '' }; }
      default: fail('Unknown command.');
    }
  }
  // every command passes through here so daily missions and achievements can follow along
  // Dec 7: vacation mode. Up to 14 days, once every 30 days, not during a war. While it is on the nation cannot be attacked and its land does not fade;
  // it ends early the moment the player gives any game order.
  const VAC = { maxD: 14, cdD: 30, keep: ['vacation', 'autodec', 'look', 'guide', 'hideguide', 'oplock'] };
  function vacation(W, u, c) { const n = W.A[u]; if (!n) fail('Found a nation first.');
    if (c.off) { if (!(n.vac > W.now)) fail('Vacation mode is not on.'); n.vac = 0; log(n, 'Vacation mode ended.', W); touch(W, u); return { msg: 'Welcome back! Vacation mode is off.' }; }
    if (n.vac > W.now) fail('Vacation mode is already on.'); const d = Math.floor(Number(c.d)); if (!(d >= 1 && d <= VAC.maxD)) fail(`Choose 1 to ${VAC.maxD} days.`);
    if (Object.keys(W.A).some(v => v !== u && atWar(W, u, v))) fail('You cannot go on vacation during a war. Make peace first.');
    if (n.vacT && W.now - n.vacT < VAC.cdD * 864e5) fail(`Vacation mode can be used once every ${VAC.cdD} days. Next: ${new Date(n.vacT + VAC.cdD * 864e5).toUTCString().slice(5, 16)}.`);
    n.vac = W.now + d * 864e5; n.vacT = W.now; log(n, `Vacation mode is on for ${d} day${d > 1 ? 's' : ''}: nobody can attack you and your land is safe. Any order you give ends it.`, W); touch(W, u);
    return { msg: `🏖 Vacation mode is on for ${d} day${d > 1 ? 's' : ''}. Nobody can attack you and your land will not fade. Giving any order ends it early.` }; }
  function exec(W, u, cmd, rng) {
    { const n0 = W.A[u], c0 = cmd || {}; if (n0 && n0.vac > W.now && !VAC.keep.includes(c0.c)) { n0.vac = 0; log(n0, 'Welcome back: your vacation mode has ended.', W); note(W, u, 'economy', '🏖 Welcome back! Your vacation mode has ended, so your nation can be attacked again.'); touch(W, u); } }
    for (const v in W.A) finSync(W, W.A[v]);
    const pre = cmd && cmd.c === 'attack' ? owner(W, Number(cmd.h)) : null, r = exec0(W, u, cmd, rng), c = cmd || {}, n = W.A[u];
    { const fc = finCat(c), oc = ['attacks', 'trade', 'covert', 'market'].includes(fc) ? fc : 'other'; for (const v in W.A) finSync(W, W.A[v], v === u ? fc : oc); }
    if (!n || c.c === 'found') return r;
    try {
      const t = n.tally = n.tally || {};
      if (c.c === 'act') { mTrack(W, u, 'ops', 1); blocGoal(W, u, 'ops'); if (['tax', 'prod', 'research', 'expand', 'recruit', 'infra'].includes(c.k)) mTrack(W, u, c.k, 1); }
      else if (c.c === 'decide') { mTrack(W, u, 'decide', 1); blocGoal(W, u, 'dec'); }
      else if (c.c === 'market') { const q = Math.floor(Number(c.q)) || 0; mTrack(W, u, c.buy ? 'import' : 'export', q); n.cnt.trades = (n.cnt.trades || 0) + 1; }
      else if (c.c === 'aid' && r && r.val >= aidMissionMin(n)) mTrack(W, u, 'aid', 1); /* the daily aid mission needs real help, not a $1 gift */
      else if (c.c === 'attack' && r && r.battle) { crisisHit(W, u, r.battle, pre); if (r.battle.win || r.battle.conquered) { t.wins = (t.wins || 0) + 1; mTrack(W, u, 'win', 1); mTrack(W, u, 'expand', 1); } if (r.battle.conquered) { t.caps = (t.caps || 0) + 1; } }
      mState(W, u); achCheck(W, u);
    } catch (e) { }
    return r;
  }


  // ===================== THE REAL WORLD (Dec 5) =====================
  // Six systems that make the world behave like the real one: real resources, national currencies, seasons and terrain, refugees, pandemics and climate change.
  // Each has its own admin switch (realRes, fxOn, seasons, refugees, pandemic, climate) and stays off until the owner switches it on.
  // World-wide state lives in W.REAL (the server's S.real): { ref: [waves], pan: outbreak or null, panHist: [], clim: { T, hist, acc, e0, em } }.
  const realF = (W, k) => !!(W && W.cfg && W.cfg[k] === true);
  const RL = W => W.REAL || (W.REAL = { ref: [], pan: null, panHist: [], clim: null });
  const incH = (W, u) => { try { return Math.max(0, pxInc(W, u)) * 6; } catch (e) { return 0; } };
  // ---------- REAL RESOURCES: the world's great deposits, where they really are ----------
  // Each one sits in the province nearest its real location and adds to that province's output. The strategic minerals (lithium, cobalt, rare earths, uranium, chip foundries)
  // also give the nation holding them a national bonus; holding every site of one mineral doubles that bonus.
  const CRIT = { lith: { n: 'Lithium', ic: '🔋', d: '+6% goods production (batteries)', goods: .06 }, cob: { n: 'Cobalt', ic: '🔋', d: '+4% goods production (batteries)', goods: .04 },
    ree: { n: 'Rare earths', ic: '🧲', d: '+4% defence and +3% goods (precision electronics)', def: .04, goods: .03 }, ura: { n: 'Uranium', ic: '☢', d: '+3% GDP (nuclear power)', gdp: .03 },
    chip: { n: 'Chip foundries', ic: '💾', d: '+4% GDP and +5% goods', gdp: .04, goods: .05 } };
  // [key, name, country, longitude, latitude, resource, extra output per 10 minutes, strategic mineral]
  const DEPOS = [
    ['ghawar', 'Ghawar oil field', 'Saudi Arabia', 49.3, 25.4, 'oil', 45], ['burgan', 'Burgan oil field', 'Kuwait', 47.9, 29.0, 'oil', 35], ['rumaila', 'Rumaila oil field', 'Iraq', 47.4, 30.3, 'oil', 35],
    ['pars', 'South Pars gas field', 'Qatar', 51.5, 25.9, 'oil', 30], ['ahvaz', 'Ahvaz oil field', 'Iran', 48.7, 31.3, 'oil', 30], ['permian', 'Permian Basin', 'United States', -102.5, 31.8, 'oil', 40],
    ['samotlor', 'West Siberian oil fields', 'Russia', 76.7, 61.2, 'oil', 40], ['orinoco', 'Orinoco oil belt', 'Venezuela', -64.0, 8.5, 'oil', 35], ['athabasca', 'Athabasca oil sands', 'Canada', -111.5, 57.0, 'oil', 30],
    ['tengiz', 'Tengiz oil field', 'Kazakhstan', 53.4, 46.1, 'oil', 25], ['delta', 'Niger Delta oil', 'Nigeria', 6.5, 5.0, 'oil', 30], ['northsea', 'North Sea oil', 'Norway', 5.5, 58.8, 'oil', 25], ['sirte', 'Sirte Basin', 'Libya', 19.0, 29.0, 'oil', 25],
    ['cornbelt', 'Corn Belt', 'United States', -93.5, 42.0, 'food', 45], ['kansas', 'Great Plains wheat', 'United States', -98.5, 38.5, 'food', 35], ['chernozem', 'Black Earth breadbasket', 'Ukraine', 33.0, 48.5, 'food', 45],
    ['pampas', 'The Pampas', 'Argentina', -61.0, -35.0, 'food', 40], ['punjab', 'Punjab plains', 'India', 75.5, 30.8, 'food', 35], ['manchuria', 'Northeast China Plain', 'China', 126.0, 46.0, 'food', 35],
    ['prairie', 'Canadian Prairies', 'Canada', -106.0, 51.0, 'food', 35], ['mekong', 'Mekong Delta rice', 'Vietnam', 105.8, 10.0, 'food', 30], ['nile', 'Nile Delta', 'Egypt', 31.0, 30.8, 'food', 30], ['mato', 'Mato Grosso soy', 'Brazil', -55.5, -13.0, 'food', 35],
    ['pilbara', 'Pilbara iron ore', 'Australia', 118.5, -22.5, 'steel', 40], ['carajas', 'Carajás iron mine', 'Brazil', -50.2, -6.1, 'steel', 35], ['kiruna', 'Kiruna iron mine', 'Sweden', 20.2, 67.8, 'steel', 30],
    ['kursk', 'Kursk iron basin', 'Russia', 37.0, 51.3, 'steel', 30], ['escondida', 'Escondida copper mine', 'Chile', -69.1, -24.3, 'steel', 35], ['shanxi', 'Shanxi coalfields', 'China', 112.5, 37.8, 'steel', 30],
    ['atacama', 'Atacama lithium flats', 'Chile', -68.2, -23.5, 'goods', 10, 'lith'], ['uyuni', 'Salar de Uyuni lithium', 'Bolivia', -67.5, -20.2, 'goods', 10, 'lith'], ['greenbushes', 'Greenbushes lithium mine', 'Australia', 116.1, -33.9, 'goods', 10, 'lith'],
    ['katanga', 'Katanga cobalt belt', 'DR Congo', 26.5, -10.7, 'steel', 15, 'cob'], ['bayanobo', 'Bayan Obo rare earths', 'China', 109.9, 41.8, 'steel', 12, 'ree'], ['mtpass', 'Mountain Pass rare earths', 'United States', -115.5, 35.5, 'steel', 10, 'ree'],
    ['chu', 'Chu-Sarysu uranium', 'Kazakhstan', 68.0, 44.5, 'steel', 8, 'ura'], ['athbasin', 'Athabasca Basin uranium', 'Canada', -105.0, 58.3, 'steel', 8, 'ura'], ['arlit', 'Arlit uranium mines', 'Niger', 7.4, 18.7, 'steel', 8, 'ura'],
    ['hsinchu', 'Hsinchu chip foundries', 'Taiwan', 121.0, 24.8, 'goods', 20, 'chip'], ['giheung', 'Giheung chip fabs', 'South Korea', 127.1, 37.2, 'goods', 15, 'chip']
  ].map(([k, n, cn, lon, lat, res, q, crit]) => ({ k, n, cn, c: [lon, lat], res, q, crit: crit || null, ic: crit ? CRIT[crit].ic : { oil: '🛢', food: '🌾', steel: '⛏', goods: '🏭' }[res] }));
  let DEPH = null;
  const depMap = () => { if (DEPH) return DEPH; DEPH = {}; const r = Math.PI / 180;
    for (const D of DEPOS) { let best = -1, bd = Infinity; for (let h = 0; h < P.length; h++) { const p = P[h]; if (!p || !p.c) continue; if (CN[p.ci] !== D.cn) continue; const dl = (p.c[0] - D.c[0]) * Math.cos(D.c[1] * r), dp = p.c[1] - D.c[1], d = dl * dl + dp * dp; if (d < bd) { bd = d; best = h; } }
      if (best < 0) continue; D.h = best; (DEPH[best] = DEPH[best] || []).push(D); }
    return DEPH; };
  const depAt = h => depMap()[h] || null;
  // which strategic minerals a nation holds: { lith: 1, ... } (2 = it holds every site of that mineral)
  function critHeld(W, u) { const c = W._crit && W._critO === W.OWN ? W._crit : (W._critO = W.OWN, W._crit = {}); if (c[u]) return c[u]; const out = {}, tot = {}, mine = {};
    if (realF(W, 'realRes')) { depMap(); for (const D of DEPOS) { if (!D.crit || D.h == null) continue; tot[D.crit] = (tot[D.crit] || 0) + 1; if (owner(W, D.h) === u) mine[D.crit] = (mine[D.crit] || 0) + 1; }
      for (const k in mine) out[k] = mine[k] >= tot[k] && tot[k] >= 2 ? 2 : 1; }
    return c[u] = out; }
  const critB = (W, u, key) => { const h = critHeld(W, u); let v = 0; for (const k in h) v += (CRIT[k][key] || 0) * h[k]; return v; };
  function depView(W) { depMap(); return DEPOS.filter(D => D.h != null).map(D => { const o = owner(W, D.h); return { k: D.k, n: D.n, ic: D.ic, h: D.h, res: D.res, q: D.q, crit: D.crit, u: o || null, own: o && W.A[o] ? W.A[o].name : null }; }); }

  // ---------- NATIONAL CURRENCIES ----------
  // Every nation's currency is worth something against the world dollar (W$). It follows the economy: growth, stability and trade lift it; debt, inflation, wars, sanctions and default sink it.
  // A weak currency makes imports dearer but pays exporters more; a strong one makes imports cheap and exports pay less (both prices move together, so there is no free profit).
  const CUR = { min: .4, max: 2.2, rate: .2, exp: .3, nmCdH: 24, names: ['dollar', 'mark', 'crown', 'franc', 'peso', 'dinar', 'rupee', 'yuan', 'pound', 'lira', 'real', 'koruna'] };
  const curV = n => n && n.cur && n.cur.v > 0 ? clamp(n.cur.v, CUR.min, CUR.max) : 1;
  const curF = (W, n) => realF(W, 'fxOn') ? Math.pow(1 / curV(n), CUR.exp) : 1;
  const curDefName = (u, n) => { const base = String((n && n.name) || 'National').replace(/^(the\s+)?(united\s+)?(land|republic|kingdom|county|empire|state|states|federation|union|commonwealth|duchy|principality|realm|nation|people's republic|democratic republic|islamic republic|sultanate|emirate|dominion)\s+of\s+(the\s+)?/i, '').split(/\s+/).find(w => w.length >= 3 && !/^(new|the|and|your|great|holy|free|our|my|of)$/i.test(w)) || 'National'; const cap_ = base.charAt(0).toUpperCase() + base.slice(1); let h = 0; for (const ch of String(u)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return `${cap_} ${CUR.names[h % CUR.names.length]}`; };
  const curName = (u, n) => (n && n.cur && n.cur.nm) || curDefName(u, n);
  // measured against the rest of the world: a nation that grows, stays stable and keeps debt and prices in check better than most has a strong currency
  const curGrowth = n => { const H = n.gdpHist || []; if (H.length < 2 || !(H[0].v > 0)) return 0; const hrs = Math.max(1, (H[H.length - 1].t - H[0].t) / HOUR); return ((n.gdp || 0) / H[0].v - 1) / hrs * 24; }; // GDP growth per day
  function curMed(W) { if (W._curMed && W._curMedT === W.now) return W._curMed; const L = Object.values(W.A).filter(n => n && n.cap != null && !(n.ai && n.ai.boss)), med = a => { a = a.filter(x => isFinite(x)).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };
    W._curMedT = W.now; return W._curMed = { g: med(L.map(curGrowth)), st: med(L.map(n => n.stability == null ? 50 : n.stability)), inf: med(L.map(n => n.infl || 0)), debt: med(L.map(debtRatio)) }; }
  // each force on a currency, as its push on the log of the rate (the World Situation page shows these as bars)
  function curParts(W, u) { const n = W.A[u]; if (!n) return []; const M = curMed(W), g = curGrowth(n), P_ = [], add = (k, nm, z) => { if (Math.abs(z) > 1e-4) P_.push({ k, n: nm, z: Math.round(z * 1e4) / 1e4 }); };
    add('growth', 'GDP growth vs the world', clamp((g - M.g) * 2, -.3, .3)); add('debt', 'Debt', -clamp((debtRatio(n) - Math.max(.3, M.debt)) * .3, -.1, .4)); add('stab', 'Stability', clamp(((n.stability == null ? 50 : n.stability) - M.st) / 200, -.2, .2));
    add('infl', 'Inflation', -clamp(((n.infl || 0) - Math.max(3, M.inf)) * .02, -.05, .4)); add('war', 'Wars', -.06 * Math.min(5, wars(W, u).length)); if (sanctioned(n)) add('sanc', 'Sanctions', -.15); if (defaultedRecently(W, n)) add('def', 'Recent default', -.4);
    add('trade', 'Trade partners', .02 * Math.min(5, traders(W, u).length)); if (n.fund && isFinite(n.fund.z)) add('fund', 'National strength', clamp(n.fund.z * .35, -.3, .3)); if (realF(W, 'pandemic')) { const p = RL(W).pan; if (p && p.inf) add('pan', 'Pandemic', -(p.inf[u] || 0) * .8); } return P_; }
  function curTarget(W, u) { if (!W.A[u]) return 1; const z = curParts(W, u).reduce((a, x) => a + x.z, 0); return clamp(Math.exp(z), CUR.min, CUR.max); }
  // the coin a leader designs for their currency: metal, shape, edge and emblem (the pictures themselves are drawn by the game screens)
  const COIN = { m: 10, s: 7, e: 5, i: 96, cdMin: 2 };
  function curCoin(W, u, o) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!realF(W, 'fxOn')) fail('National currencies are switched off.'); o = o || {}; const k = {}; for (const [x, mx] of [['m', COIN.m], ['s', COIN.s], ['e', COIN.e], ['i', COIN.i]]) { const v = Math.floor(Number(o[x])); if (!(v >= 0 && v < mx)) fail('Choose a design from the list.'); k[x] = v; }
    const c = n.cur = n.cur || { v: 1, h: [] }; if (c.coinT && W.now - c.coinT < COIN.cdMin * MIN) fail('Give the mint a moment before the next design.'); c.coin = k; c.coinT = W.now; touch(W, u); return { msg: 'Your new coin has been minted.' }; }
  function curStep(W, u, rng) { const n = W.A[u]; if (!n || n.cap == null) return; const c = n.cur = n.cur || { v: 1, h: [] }; const t = curTarget(W, u), noise = 1 + ((rng ? rng() : .5) - .5) * .02;
    c.v = Math.round(clamp((c.v + (t - c.v) * CUR.rate) * noise, CUR.min, CUR.max) * 1e4) / 1e4; c.h = [...(c.h || []), [W.now, c.v]].slice(-72); { const o = c.h.find(x => x[0] >= W.now - 864e5) || c.h[0]; c.d24 = o && o[1] > 0 ? Math.round((c.v / o[1] - 1) * 1e4) / 1e4 : 0; } touch(W, u); }
  function curRename(W, u, nm) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!realF(W, 'fxOn')) fail('National currencies are switched off.'); nm = String(nm || '').replace(/\s+/g, ' ').trim();
    if (!/^[\p{L}][\p{L} '-]{1,23}$/u.test(nm)) fail('Use 2 to 24 letters (spaces, hyphens and apostrophes are fine).'); const c = n.cur = n.cur || { v: 1, h: [] };
    if (c.nmT && W.now - c.nmT < CUR.nmCdH * HOUR) fail(`You can rename your currency again in ${fmtT(c.nmT + CUR.nmCdH * HOUR - W.now)}.`); c.nm = nm; c.nmT = W.now; touch(W, u); return { msg: `Your currency is now the ${nm}.` }; }

  // ---------- SEASONS AND TERRAIN ----------
  // Real-world seasons from today's date: winter strengthens defenders in the cold north and south (General Winter), the monsoon bogs down South and Southeast Asia and West Africa,
  // jungles slow every attacker, and desert heat in summer wears attackers down. Mountains and rivers still count as before.
  function seasonInfo(W, h) { if (!realF(W, 'seasons')) return null; const p = P[h]; if (!p || !p.c) return null; const [lon, lat] = p.c, al = Math.abs(lat), mo = new Date(W.now || Date.now()).getUTCMonth(), north = lat >= 0;
    const winter = north ? [11, 0, 1].includes(mo) : [5, 6, 7].includes(mo), edge = north ? [10, 2].includes(mo) : [4, 8].includes(mo), summer = north ? [5, 6, 7].includes(mo) : [11, 0, 1].includes(mo), ks = []; let f = 1;
    if (winter || edge) { const cont = al >= 60 || (north && lat >= 50 && lon >= 25 && lon <= 145) || (north && lat >= 48 && lon >= -125 && lon <= -60), w = cont ? .4 : al >= 45 ? .12 : al >= 35 ? .05 : 0, x = w * (winter ? 1 : .5) + (p.m && w ? .1 : 0); if (x > 0) { f *= 1 + x; ks.push({ ic: '❄', n: cont && winter ? 'Deep winter' : 'Winter', f: x }); } }
    if ([5, 6, 7, 8].includes(mo) && ((lon >= 60 && lon <= 125 && lat >= 5 && lat <= 30) || (lon >= -18 && lon <= 15 && lat >= 4 && lat <= 15))) { const x = lon >= 60 ? .2 : .12; f *= 1 + x; ks.push({ ic: '🌧', n: 'Monsoon rains', f: x }); }
    if (al < 12 && p.t !== 'D' && ((lon >= -80 && lon <= -44) || (lon >= 8 && lon <= 32) || (lon >= 95 && lon <= 155))) { f *= 1.15; ks.push({ ic: '🌴', n: 'Jungle', f: .15 }); }
    if (summer && p.t === 'D' && al < 40) { f *= 1.1; ks.push({ ic: '🔥', n: 'Desert summer heat', f: .1 }); }
    return ks.length ? { f: Math.min(1.6, f), ks } : null; }
  const seasonF = (W, h) => { const s = seasonInfo(W, h); return s ? s.f : 1; };
  // what each part of the world is going through right now (for the World Situation page)
  function seasonNow(W) { const mo = new Date(W.now || Date.now()).getUTCMonth(), nw = [11, 0, 1].includes(mo), sw = [5, 6, 7].includes(mo), mon = [5, 6, 7, 8].includes(mo);
    return { mo, north: nw ? 'winter' : [2, 3, 4].includes(mo) ? 'spring' : sw ? 'summer' : 'autumn', south: sw ? 'winter' : [2, 3, 4].includes(mo) ? 'autumn' : nw ? 'summer' : 'spring', monsoon: mon }; }

  // ---------- CLIMATE CHANGE ----------
  // Heavy industry everywhere (steel, goods and oil output) slowly warms the planet. Warming brings more droughts, fires, storms and floods, rising seas that cut the output of
  // low coastal land, heat that hurts farms in the tropics, and opens the Arctic to farming and shipping. Nations can join the Climate Accord: their heavy industry runs 5% below
  // normal and emits 35% less, and their people like it (+2 approval).
  const CLIM = { green: { max: 3, cut: .15 }, cc: { cool: .3, goalF: .15, grow: 1.5, min: 1e8 }, boost: 4, T0: 1.2, min: 1.0, max: 4.5, up: .006, down: .0018, maxUp: .012, accCut: .35, accProd: .95, accAp: 2, accLeaveH: 24, seaFrom: 2.0, seaSpan: 2.5, seaMax: .5, arcFrom: 1.8, heatFrom: 1.5,
    low: new Set(['Bangladesh', 'Netherlands', 'Vietnam', 'Egypt', 'Belgium', 'Bahamas', 'Fiji', 'Vanuatu', 'Solomon Islands', 'Myanmar', 'Guyana', 'Suriname', 'Gambia', 'Bermuda']) };
  const climOn = W => realF(W, 'climate');
  const climT = W => { const c = RL(W).clim; return c && c.T > 0 ? c.T : CLIM.T0; };
  const seaRisk = h => { const p = P[h]; if (!p || !p.co || !p.c) return false; return CLIM.low.has(CN[p.ci]) || (Math.abs(p.c[1]) <= 30 && (p.t === 'F' || p.t === 'P')); };
  const seaLoss = T => clamp((T - CLIM.seaFrom) / CLIM.seaSpan, 0, CLIM.seaMax);
  const climDisF = W => climOn(W) ? 1 + Math.max(0, climT(W) - CLIM.T0) * .6 : 1;
  const inAccord = (W, u) => climOn(W) && !!(RL(W).clim && RL(W).clim.acc && RL(W).clim.acc[u]);
  // a province's output under the current climate (changes q in place)
  function climProv(W, h, q) { if (!climOn(W)) return; const p = P[h]; if (!p || !p.c) return; const T = climT(W), al = Math.abs(p.c[1]);
    if (seaRisk(h)) { const l = seaLoss(T); if (l > 0) for (const k in q) q[k] *= 1 - l; }
    if (al >= 60 && T > CLIM.arcFrom) { const k = clamp((T - CLIM.arcFrom) / 1, 0, 1); q.food *= 1 + .4 * k; q.goods += 4 * k; }
    if (al < 25 && T > CLIM.heatFrom) q.food *= 1 - .1 * clamp(T - CLIM.heatFrom, 0, 3); }
  /* Dec 8 (StunningSteve's idea): fusion power is clean. A finished Fusion Reactor, or owning the Fusion Power Grid, cuts that nation's emissions by CLIM.fusion on top of green energy. */
  CLIM.fusion = .3; const fusionN = n => !n ? 0 : (n.gpdone && n.gpdone.fusion ? 1 : 0) + (n.uwon && n.uwon.fusion ? 1 : 0), fusionOn = n => fusionN(n) > 0, fusionMul = n => Math.pow(1 - CLIM.fusion, fusionN(n)); /* Dec 10: the Reactor and the Grid each cut 30%, and they stack (both: 51%) */
  function climStep(W) { const R_ = RL(W), c = R_.clim = R_.clim || { T: CLIM.T0, hist: [], acc: {}, e0: 0, t: W.now }; c.acc = c.acc || {}; let E = 0, RAW = 0, ACC = 0; const em = {};
    for (const u of Object.keys(W.A)) { const n = W.A[u]; if (!n || n.cap == null || (n.ai && n.ai.boss)) continue; let p; try { p = production(W, u); } catch (e) { continue; } const raw = (p.steel || 0) + (p.goods || 0) + (p.oil || 0), e = raw * (c.acc[u] ? 1 - CLIM.accCut : 1) * (1 - CLIM.green.cut * Math.min(CLIM.green.max, n.green || 0)) * (fusionMul(n)); E += e; em[u] = e; RAW += raw; if (c.acc[u]) ACC += raw; }
    // Dec 7: the more of the world's industry is in the Accord, the faster the planet can cool (with every big emitter in, it cools for real)
    const accShare = RAW > 0 ? ACC / RAW : 0; c.accShare = Math.round(accShare * 1000) / 1000;
    if (!(c.e0 > 0)) c.e0 = Math.max(1, E); const dT = clamp(CLIM.up * E / c.e0 - CLIM.down * (1 + CLIM.boost * accShare), -CLIM.down * (1 + CLIM.boost), CLIM.maxUp); c.T = Math.round(clamp((c.T || CLIM.T0) + dT, CLIM.min, CLIM.max) * 1e4) / 1e4; c.t = W.now; c.E = Math.round(E); c.dT = Math.round(dT * 1e5) / 1e5; ccState(W);
    c.em = Object.fromEntries(Object.entries(em).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([u, e]) => [u, Math.round(e / Math.max(1, E) * 1000) / 10]));
    c.hist = [...(c.hist || []), [W.now, c.T]].slice(-168); return c; }
  // Dec 7: green energy (a nation's own emissions, up to 3 levels of -15%) and the world carbon-capture project (everyone funds it; when it is full the planet cools 0.3 °C)
  const greenCost = (W, u) => { const n = W.A[u], L = ((n && n.green) || 0) + 1; return { cash: Math.max(5e8, Math.round(((n && n.gdp) || 0) * .04 * L)), steel: 3000 * L, goods: 3000 * L }; };
  function greenUp(W, u) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!climOn(W)) fail('Climate change is switched off.'); const L = n.green || 0; if (L >= CLIM.green.max) fail('Your green energy is already at the top level.');
    const c = greenCost(W, u); if (n.cash < c.cash || (n.res.steel || 0) < c.steel || (n.res.goods || 0) < c.goods) fail(`Green energy level ${L + 1} costs ${money(c.cash)}, ${num(c.steel)} steel and ${num(c.goods)} goods.`);
    n.cash -= c.cash; n.res.steel -= c.steel; n.res.goods -= c.goods; n.green = L + 1; n.approval = clamp((n.approval || 50) + 1, 0, 100); gainXP(W, u, 20 * (L + 1)); news(W, u, `🌿 ${n.name} built green energy level ${L + 1}: its emissions are down ${Math.round(CLIM.green.cut * (L + 1) * 100)}%.`); touch(W, u);
    return { msg: `🌿 Green energy level ${L + 1}: your heavy industry now emits ${Math.round(CLIM.green.cut * (L + 1) * 100)}% less, for good. +1 approval.` }; }
  function ccGoal(W, round) { let g = 0; for (const n of Object.values(W.A)) if (n && !n.ai) g += n.gdp || 0; return Math.max(1e11, Math.round(g * CLIM.cc.goalF * Math.pow(CLIM.cc.grow, round || 0))); }
  function ccState(W) { const c = RL(W).clim = RL(W).clim || { T: CLIM.T0, hist: [], acc: {}, e0: 0 }; if (!c.cc) c.cc = { round: 0, goal: ccGoal(W, 0), pool: 0, by: {}, done: 0 }; return c.cc; }
  function carbonGive(W, u, amt) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!climOn(W)) fail('Climate change is switched off.'); const a = Math.floor(Number(amt)); if (!(a >= CLIM.cc.min)) fail(`Give at least ${money(CLIM.cc.min)}.`); if (a > n.cash) fail('You do not have that much money.');
    const cc = ccState(W), c = RL(W).clim, give = Math.min(a, cc.goal - cc.pool); n.cash -= give; cc.pool += give; cc.by[u] = (cc.by[u] || 0) + give; gainXP(W, u, Math.min(40, Math.round(10 + 30 * give / cc.goal))); touch(W, u); W.realch = true;
    let msg = `🌍 You put ${money(give)} into carbon capture: ${Math.round(cc.pool / cc.goal * 100)}% funded.`;
    if (cc.pool >= cc.goal) { const was = c.T; c.T = Math.round(Math.max(CLIM.min, (c.T || CLIM.T0) - CLIM.cc.cool) * 1e4) / 1e4; for (const v of Object.keys(cc.by)) { const m = W.A[v]; if (m) { m.approval = clamp((m.approval || 50) + 3, 0, 100); note(W, v, 'economy', `🌍 Carbon capture is complete and the planet cooled from +${was.toFixed(2)} °C to +${c.T.toFixed(2)} °C. Thank you for helping! +3 approval.`); touch(W, v); } }
      news(W, u, `🌍 The world's carbon-capture project is complete: the planet cooled by ${CLIM.cc.cool} °C, to +${c.T.toFixed(2)} °C.`); c.cc = { round: cc.round + 1, goal: ccGoal(W, cc.round + 1), pool: 0, by: {}, done: (cc.done || 0) + 1, last: { t: W.now, from: was, to: c.T, by: Object.keys(cc.by).length } }; msg += ' That finished it: the planet cools 0.3 °C!'; }
    return { msg }; }
  function accordSet(W, u, on) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!climOn(W)) fail('Climate change is switched off.'); const c = RL(W).clim = RL(W).clim || { T: CLIM.T0, hist: [], acc: {}, e0: 0 }; c.acc = c.acc || {};
    if (on) { if (c.acc[u]) fail('You are already in the Climate Accord.'); c.acc[u] = W.now; n.accord = W.now; news(W, u, `🌱 ${n.name} has joined the Climate Accord.`); touch(W, u); W.realch = true; return { msg: 'You joined the Climate Accord: your heavy industry runs 5% below normal and emits 35% less, and your people approve (+2 approval).' }; }
    if (!c.acc[u]) fail('You are not in the Climate Accord.'); if (W.now - c.acc[u] < CLIM.accLeaveH * HOUR) fail(`Members must stay at least ${CLIM.accLeaveH} hours. You can leave in ${fmtT(c.acc[u] + CLIM.accLeaveH * HOUR - W.now)}.`);
    delete c.acc[u]; delete n.accord; news(W, u, `${n.name} has walked out of the Climate Accord.`); touch(W, u); W.realch = true; return { msg: 'You left the Climate Accord.' }; }

  // ---------- PANDEMICS ----------
  // An outbreak starts in one nation and spreads across borders, along trade and alliance links and to nearby nations. Each nation picks a policy: none, masks
  // (spread −20%, GDP −1%), lockdown (spread −70%, GDP −12%, production −10%, and approval falls after 12 hours) or closed borders (imports of the disease −90%, GDP −3%).
  // Sick workers cut GDP and production; deaths depend on health care. The vaccine race: nations fund research; the first to finish vaccinates its people and sells doses to the rest.
  const PAN = { gamma: 1 / 16, imp: .05, far: 2500, pol: { none: { b: 1, gdp: 1, prod: 1, imp: 1 }, masks: { b: .8, gdp: .99, prod: 1, imp: .9 }, lockdown: { b: .3, gdp: .88, prod: .9, imp: .4 }, closed: { b: .9, gdp: .97, prod: 1, imp: .1 } },
    fundH: 4, fundP: .2, fundCdH: 2, minH: 24, genH: 24, doseH: 3, vaxRate: .04, vaxMax: .9, maxDays: 6, endFrac: .002, minAgeH: 36, lockApH: 12, lockAp: .05,
    names: [['Kestrel', 'flu'], ['Ashfall', 'fever'], ['Meridian', 'virus'], ['Coral', 'flu'], ['Northwind', 'fever'], ['Silverline', 'virus'], ['Harbor', 'flu'], ['Redstone', 'fever'], ['Tamarind', 'virus'], ['Glacier', 'flu']] };
  const panOn = W => realF(W, 'pandemic') && !!(RL(W).pan && !RL(W).pan.over);
  const panI = (W, u) => panOn(W) ? (RL(W).pan.inf[u] || 0) : 0;
  const panPol = (W, u) => { const n = W.A[u]; if (!n) return 'none'; if (n.ai) { const I = panI(W, u); return I > .05 ? 'lockdown' : I > .01 ? 'masks' : 'none'; } return n.panP && PAN.pol[n.panP] ? n.panP : 'none'; };
  function panStart(W, origin, rng, o) { const R_ = RL(W); if (R_.pan && !R_.pan.over) fail('An outbreak is already under way.'); rng = rng || Math.random; o = o || {};
    const ids = Object.keys(W.A).filter(u => W.A[u] && W.A[u].cap != null && !(W.A[u].ai && W.A[u].ai.boss)); if (!ids.length) return null; const u0 = origin && W.A[origin] ? origin : ids[Math.floor(rng() * ids.length)];
    const nm = PAN.names[Math.floor(rng() * PAN.names.length)], R0 = o.R0 || 1.7 + rng() * .8, ifr = o.ifr || .002 + rng() * .006, code = `${['H', 'N', 'K'][Math.floor(rng() * 3)]}${1 + Math.floor(rng() * 9)}${['N', 'X', 'R'][Math.floor(rng() * 3)]}${1 + Math.floor(rng() * 9)}`;
    const p = R_.pan = { id: Math.floor(rng() * 1e9).toString(36), name: `${nm[0]} ${nm[1]} (${code})`, origin: u0, start: W.now, R0: Math.round(R0 * 100) / 100, ifr: Math.round(ifr * 1e4) / 1e4, inf: { [u0]: .01 }, rec: {}, vac: {}, dead: {}, vax: {}, vaxCd: {}, ok: {}, vaxBy: null, vaxT: 0, sales: {}, hit: { [u0]: W.now }, hist: [[W.now, Math.round((W.A[u0].pop || 0) * .01)]], t: W.now };
    news(W, u0, `🦠 A new disease, the ${p.name}, has been found in ${W.A[u0].name}. Health officials warn it spreads easily.`); for (const u of ids) if (!W.A[u].ai) note(W, u, 'event', `🦠 Outbreak: the ${p.name} has appeared in ${W.A[u0].name}. Choose your response on the World Situation page (masks, lockdown or closed borders) and join the vaccine race.`);
    W.realch = true; return p; }
  function panStep(W, dtH, rng) { const p = RL(W).pan; if (!p || p.over) return; const ids = Object.keys(W.A).filter(u => W.A[u] && W.A[u].cap != null && !(W.A[u].ai && W.A[u].ai.boss)); if (!ids.length) return;
    const nb = {}; for (const h of Object.keys(W.OWN)) { const u = W.OWN[h].u; for (const j of land(+h)) { const v = owner(W, j); if (v && v !== u) (nb[u] = nb[u] || new Set()).add(v); } }
    const beta = p.R0 * PAN.gamma, I0 = {}; for (const u of ids) I0[u] = p.inf[u] || 0;
    for (const u of ids) { const n = W.A[u], pol = PAN.pol[panPol(W, u)], I = I0[u], Rc = p.rec[u] || 0, V = p.vac[u] || 0, S = Math.max(0, 1 - I - Rc - V), hl = n.health == null ? 50 : n.health;
      let imp = 0; const cu = n.cap; for (const v of ids) { if (v === u || !(I0[v] > 0)) continue; let w = 0; if (nb[u] && nb[u].has(v)) w = 1; else if (pact(W, u, v, 'trade') || pact(W, u, v, 'ally')) w = .5; else if (P[cu] && P[W.A[v].cap] && kmBetween(cu, W.A[v].cap) < PAN.far) w = .15; if (!w) continue; w *= pol.imp * PAN.pol[panPol(W, v)].imp; imp += w * I0[v]; }
      const hF = 1.25 - hl / 100 * .5, newI = (beta * pol.b * hF * I * S + PAN.imp * beta * imp * S) * dtH, rec = PAN.gamma * I * dtH, dead = Math.max(0, rec * p.ifr * (1.5 - hl / 100) * (n.pop || 0));
      let I1 = clamp(I + newI - rec, 0, 1); if (I1 < 1e-6) I1 = 0; p.inf[u] = Math.round(I1 * 1e6) / 1e6; p.rec[u] = Math.round(clamp(Rc + rec, 0, 1) * 1e6) / 1e6;
      if (p.ok[u]) p.vac[u] = Math.round(Math.min(PAN.vaxMax, V + PAN.vaxRate * dtH * Math.max(0, 1 - V - Rc)) * 1e4) / 1e4;
      if (dead >= 1) { const d = Math.min(Math.floor(dead), Math.floor((n.pop || 0) * .01)); n.pop = Math.max(0, (n.pop || 0) - d); p.dead[u] = (p.dead[u] || 0) + d; if (tpOn(W)) try { tpSync(W, u); } catch (e) {} touch(W, u); }
      if (I1 >= .01 && !p.hit[u]) { p.hit[u] = W.now; if (!n.ai) note(W, u, 'event', `🦠 The ${p.name} has spread to ${n.name}: ${(I1 * 100).toFixed(1)}% of your people are sick. Open World Situation to choose masks, a lockdown or closed borders.`); }
      if (!n.ai && n.panP === 'lockdown' && n.panPT && W.now - n.panPT > PAN.lockApH * HOUR) { n.approval = clamp((n.approval || 50) - PAN.lockAp * dtH * 12, 0, 100); touch(W, u); } }
    const tot = ids.reduce((s, u) => s + (p.inf[u] || 0) * (W.A[u].pop || 0), 0), all = ids.reduce((s, u) => s + (W.A[u].pop || 0), 0);
    if (!p.hist.length || W.now - p.hist[p.hist.length - 1][0] >= HOUR) p.hist = [...p.hist, [W.now, Math.round(tot)]].slice(-200);
    if ((W.now - p.start > PAN.minAgeH * HOUR && tot / Math.max(1, all) < PAN.endFrac) || W.now - p.start > PAN.maxDays * 864e5) panEnd(W, 'it has died out'); W.realch = true; }
  function panEnd(W, why) { const R_ = RL(W), p = R_.pan; if (!p) return; const dead = Object.values(p.dead).reduce((a, b) => a + b, 0);
    /* Dec 9: the recap card: the three nations hit hardest and the three that came through best (deaths per million people, real nations only) */
    let recap = null; try { const L = Object.keys(W.A).filter(u => W.A[u] && !W.A[u].ai && W.A[u].cap != null && (W.A[u].pop || 0) > 0).map(u => ({ u, name: W.A[u].name, d: Math.round((p.dead || {})[u] || 0), pm: Math.round(((p.dead || {})[u] || 0) / W.A[u].pop * 1e6), v: !!(p.ok || {})[u] })); if (L.length) { const by = L.slice().sort((x, y) => y.pm - x.pm); const touched = by.filter(x => x.d > 0); /* 'came through best' is among nations the disease actually reached, so an untouched newcomer does not top it */ recap = { n: L.length, hit: by.slice(0, 3), best: (touched.length >= 3 ? touched : by).slice().reverse().slice(0, 3), why: String(why || '').slice(0, 80) }; } } catch (e) {}
    R_.panHist = [{ name: p.name, start: p.start, end: W.now, dead, vaxBy: p.vaxBy, vaxName: p.vaxBy && W.A[p.vaxBy] ? W.A[p.vaxBy].name : null, origin: W.A[p.origin] ? W.A[p.origin].name : '?', recap }, ...(R_.panHist || [])].slice(0, 10);
    R_.pan = null; for (const u of Object.keys(W.A)) { const n = W.A[u]; if (n && (n.panP || n.panPT)) { delete n.panP; delete n.panPT; touch(W, u); } } W.realch = true; W.news.push(`🎉 The ${p.name} pandemic is over: ${why}. ${num(dead)} people died worldwide.`); return R_.panHist[0]; }
  function panPolicy(W, u, pol) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!panOn(W)) fail('There is no outbreak right now.'); if (!PAN.pol[pol]) fail('Unknown policy.');
    if ((n.panP || 'none') === pol) fail('That is already your policy.'); n.panP = pol === 'none' ? undefined : pol; if (pol === 'lockdown') n.panPT = W.now; else delete n.panPT; if (!n.panP) delete n.panP; touch(W, u); W.realch = true;
    return { msg: { none: 'Restrictions lifted: life goes back to normal.', masks: 'Masks and distancing ordered: spread −20%, GDP −1%.', lockdown: `Lockdown ordered: spread −70%, GDP −12%, production −10%. After ${PAN.lockApH} hours people grow restless and approval starts falling.`, closed: 'Borders closed: the disease arrives 90% less from abroad, GDP −3%.' }[pol] }; }
  const vaxCost = (W, u) => Math.max(2e6, Math.round(incH(W, u) * PAN.fundH / 1e5) * 1e5);
  const doseCost = (W, u) => Math.max(2e6, Math.round(incH(W, u) * PAN.doseH / 1e5) * 1e5);
  function vaxFund(W, u) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const p = RL(W).pan; if (!panOn(W)) fail('There is no outbreak right now.'); if (p.ok[u]) fail('Your people already have a vaccine.');
    if ((p.vaxCd[u] || 0) > W.now) fail(`Your labs are still working on the last round. Fund them again in ${fmtT(p.vaxCd[u] - W.now)}.`); const cost = vaxCost(W, u); { const lab0 = .8 + (n.edu == null ? 50 : n.edu) / 250, gen0 = p.vaxT && W.now - p.vaxT > PAN.genH * HOUR ? 2 : 1, left = p.start + PAN.minH * HOUR - W.now; /* Dec 9: a round that could only be capped at 99% during trials is refused, not charged */
      if (left > 0 && (p.vax[u] || 0) + PAN.fundP * lab0 * gen0 >= .99) { const sec = Math.ceil(left / 1000), hh = Math.floor(sec / 3600), mm = Math.floor(sec % 3600 / 60), ss = sec % 60; fail(`Trials are still running. Your vaccine can't pass ${Math.round(Math.min(.99, (p.vax[u] || 0) + PAN.fundP * lab0 * gen0) * 100)}% until they end in ${hh ? hh + 'h ' : ''}${hh || mm ? mm + 'm ' : ''}${ss}s. Nothing was charged.`); } } if (n.cash < cost) fail(`A round of vaccine research costs ${money(cost)}.`);
    n.cash -= cost; n.spent = (n.spent || 0) + cost; const lab = .8 + (n.edu == null ? 50 : n.edu) / 250, gen = p.vaxT && W.now - p.vaxT > PAN.genH * HOUR ? 2 : 1; let pr = (p.vax[u] || 0) + PAN.fundP * lab * gen;
    const early = W.now - p.start < PAN.minH * HOUR; if (pr >= 1 && early) pr = .99; p.vax[u] = Math.round(Math.min(1, pr) * 1000) / 1000; p.vaxCd[u] = W.now + PAN.fundCdH * HOUR; touch(W, u); W.realch = true;
    if (p.vax[u] >= 1) { p.ok[u] = W.now; if (!p.vaxBy) { p.vaxBy = u; p.vaxT = W.now; n.prestige = (n.prestige || 0) + 5; gainXP(W, u, 500); news(W, u, `💉 ${n.name} has won the vaccine race against the ${p.name}! It is vaccinating its people and selling doses to the world.`);
        for (const v of Object.keys(W.A)) if (v !== u && W.A[v] && !W.A[v].ai) note(W, v, 'event', `💉 ${n.name} has a vaccine for the ${p.name}. You can buy doses on the World Situation page, or keep funding your own research (it gets cheaper in ${PAN.genH} hours).`);
        return { msg: `💉 You won the vaccine race! Your people are being vaccinated, every other nation can buy doses from you, and you earned 5 prestige.` }; }
      return { msg: '💉 Your own vaccine is ready. Your people are being vaccinated.' }; }
    return { msg: `Research funded: your vaccine is ${Math.round(p.vax[u] * 100)}% done${early && pr >= .99 ? ' (trials need at least ' + PAN.minH + ' hours from the outbreak)' : ''}.` }; }
  function vaxBuy(W, u) { const n = W.A[u]; if (!n) fail('Found a nation first.'); const p = RL(W).pan; if (!panOn(W)) fail('There is no outbreak right now.'); if (p.ok[u]) fail('Your people already have a vaccine.');
    const s = p.vaxBy, sn = s && W.A[s]; if (!sn) fail('Nobody has a vaccine to sell yet.'); if (atWar(W, u, s)) fail(`${sn.name} will not sell doses to a nation it is at war with.`); const cost = doseCost(W, u); if (n.cash < cost) fail(`Doses for your whole nation cost ${money(cost)}.`);
    n.cash -= cost; n.spent = (n.spent || 0) + cost; sn.cash += cost; sn.rev = (sn.rev || 0) + cost; p.sales[u] = cost; p.ok[u] = W.now; touch(W, u, s); W.realch = true; note(W, s, 'economy', `💉 ${n.name} bought vaccine doses from you for ${money(cost)}.`);
    return { msg: `You bought vaccine doses from ${sn.name} for ${money(cost)}. Your people are being vaccinated.` }; }

  // ---------- REFUGEES ----------
  // Wars, disasters, nuclear strikes, famine and rising seas push people out of their homes. They head for nations nearby (within 4,000 km) and to the allies of their homeland.
  // Each nation sets a border policy: open (takes its full share), limited (the default: a smaller share, at most 0.5% of its people per wave) or closed. New arrivals
  // live in camps that cost money every hour, then settle over about a day and become citizens (more people, more GDP). Closing your border on an ally's refugees costs a
  // point of prestige; taking them in earns prestige. Anyone nobody takes in goes home after 24 hours.
  const REF = { near: 4000, step: .25, quotaPct: .005, ageH: 24, settleH: 24, costPc: .01, pres: 2e5, maxWaves: 30, apCamp: .01, ap: .1 };
  const refOn = W => realF(W, 'refugees');
  const refPol = n => n && ['open', 'quota', 'closed'].includes(n.border) ? n.border : 'quota';
  function refAdd(W, from, people, why) { if (!refOn(W)) return null; const n = W.A[from]; if (!n || n.cap == null || (n.ai && n.ai.boss)) return null; people = Math.floor(Math.min(people, (n.pop || 0) * .2)); if (!(people >= 1000)) return null;
    const R_ = RL(W); R_.ref = R_.ref || []; n.pop = Math.max(0, (n.pop || 0) - people); if (tpOn(W)) try { tpSync(W, from); } catch (e) {} touch(W, from);
    { const old = R_.ref.find(x => x.from === from && x.why === why && x.left > 0 && W.now - x.t < HOUR); if (old) { old.n += people; old.left += people; W.realch = true; return old; } } // one wave per cause per hour, not a new card for every lost province
    const w = { id: Math.floor(Math.random() * 1e9).toString(36) + W.now.toString(36).slice(-4), from, name: n.name, n: people, left: people, why, t: W.now, acc: {}, snub: {} }; R_.ref.unshift(w); R_.ref = R_.ref.slice(0, REF.maxWaves); W.realch = true;
    if (!n.ai) note(W, from, 'event', `🧳 ${num(people)} of your people have fled ${why}. They are looking for safety abroad and will come home in ${REF.ageH} hours if nobody takes them in.`); return w; }
  function refStep(W, dtH) { const R_ = RL(W); if (!R_.ref || !R_.ref.length) return; const ids = Object.keys(W.A).filter(u => W.A[u] && W.A[u].cap != null && !(W.A[u].ai && W.A[u].ai.boss));
    for (const w of R_.ref) { if (!(w.left > 0)) continue; const src = W.A[w.from];
      if (W.now - w.t > REF.ageH * HOUR || !src) { if (src) { src.pop = (src.pop || 0) + w.left; touch(W, w.from); } w.home = w.left; w.left = 0; W.realch = true; continue; }
      const cands = []; const sc = src.cap;
      for (const v of ids) { if (v === w.from || atWar(W, v, w.from)) continue; const n = W.A[v]; const d = P[sc] && P[n.cap] ? kmBetween(sc, n.cap) : 1e9; const ally = pact(W, v, w.from, 'ally') || !!(blocOf(W, v) && blocOf(W, v) === blocOf(W, w.from));
        if (d > REF.near && !ally) continue; const pol = refPol(n);
        if (pol === 'closed') { if (ally && !w.snub[v]) { w.snub[v] = W.now; n.prestige = Math.max(0, (n.prestige || 0) - 1); touch(W, v); if (!src.ai) note(W, w.from, 'diplo', `🚧 Your ally ${n.name} closed its border to your refugees.`); if (!n.ai) note(W, v, 'diplo', `🚧 You turned away refugees from your ally ${src.name}: −1 prestige.`); } continue; }
        let cap = Infinity; if (pol === 'quota') cap = Math.max(0, Math.floor((n.pop || 0) * REF.quotaPct) - (w.acc[v] || 0)); if (cap <= 0) continue;
        cands.push({ v, wt: (pol === 'open' ? 1 : .35) * (ally ? 1.5 : 1) / (1 + d / 1500), cap, ally }); }
      if (!cands.length) continue; const mv = w.left < 2000 ? w.left : Math.ceil(w.left * Math.min(1, REF.step * dtH * 12)); const sw = cands.reduce((s, c) => s + c.wt, 0); let moved = 0;
      for (const c of cands) { const k = Math.min(c.cap, Math.floor(mv * c.wt / sw)); if (k < 1) continue; const n = W.A[c.v]; n.refC = (n.refC || 0) + k; w.acc[c.v] = (w.acc[c.v] || 0) + k; moved += k;
        if (c.ally) { n.refHelp = (n.refHelp || 0) + k; while (n.refHelp >= REF.pres) { n.refHelp -= REF.pres; n.prestige = (n.prestige || 0) + 1; if (!n.ai) note(W, c.v, 'diplo', `🤝 Your people took in refugees from your ally ${src.name}: +1 prestige.`); } }
        touch(W, c.v); }
      w.left = Math.max(0, w.left - moved); if (moved) W.realch = true; if (w.left > 0 && w.left < 200) { src.pop = (src.pop || 0) + w.left; w.home = (w.home || 0) + w.left; w.left = 0; touch(W, w.from); W.realch = true; } }
    for (const u of ids) { const n = W.A[u]; if (!(n.refC > 0)) continue; const k = Math.min(n.refC, Math.max(1, Math.ceil(n.refC * dtH / REF.settleH))), pc = (n.gdp || 0) / Math.max(1, n.pop || 1), cost = Math.round(n.refC * pc * REF.costPc * dtH);
      n.refC -= k; n.pop = (n.pop || 0) + k; if (cost > 0) { const pay = Math.min(cost, Math.max(0, n.cash)); n.cash -= pay; n.spent = (n.spent || 0) + pay; if (cost > pay) n.debt = (n.debt || 0) + (cost - pay); }
      if (n.refC > (n.pop || 0) * REF.apCamp) n.approval = clamp((n.approval || 50) - REF.ap * dtH * 12, 0, 100); if (n.refC < 1) delete n.refC; touch(W, u); }
    R_.ref = R_.ref.filter(w => w.left > 0 || W.now - w.t < (REF.ageH + 12) * HOUR); }
  function borderSet(W, u, pol) { const n = W.A[u]; if (!n) fail('Found a nation first.'); if (!refOn(W)) fail('Refugees are switched off.'); if (!['open', 'quota', 'closed'].includes(pol)) fail('Unknown border policy.');
    n.border = pol; touch(W, u); return { msg: { open: 'Border open: you take your full share of refugees. They cost money while in camps, then settle and grow your population.', quota: 'Border limited: you take a smaller share, at most 0.5% of your population per wave.', closed: 'Border closed: no refugees. Turning away an ally\'s refugees costs a point of prestige.' }[pol] }; }

  // ---------- the national effects of all six, used by production, GDP and defence ----------
  function realPF(W, u, k) { let f = 1; if (realF(W, 'realRes') && k === 'goods') f *= 1 + critB(W, u, 'goods'); if (panOn(W)) { f *= 1 - .3 * panI(W, u); f *= PAN.pol[panPol(W, u)].prod; } if (inAccord(W, u) && (k === 'steel' || k === 'goods')) f *= CLIM.accProd; return f; }
  function realGdpF(W, u) { let f = 1; if (realF(W, 'realRes')) f *= 1 + critB(W, u, 'gdp'); if (panOn(W)) { f *= 1 - .35 * panI(W, u); f *= PAN.pol[panPol(W, u)].gdp; } return f; }
  const realDefF = (W, v, h) => seasonF(W, h) * (realF(W, 'realRes') ? 1 + critB(W, v, 'def') : 1);
  // one nation's view of all of it (for its World Situation page)
  function realMine(W, u) { const n = W.A[u]; if (!n) return null; const o = {};
    if (realF(W, 'realRes')) { const h = critHeld(W, u); o.crit = Object.keys(h).map(k => ({ k, n: CRIT[k].n, ic: CRIT[k].ic, d: CRIT[k].d, mono: h[k] === 2 })); }
    if (realF(W, 'fxOn')) o.cur = { v: curV(n), nm: curName(u, n), tgt: Math.round(curTarget(W, u) * 1e3) / 1e3, f: Math.round(curF(W, n) * 1e3) / 1e3, h: (n.cur && n.cur.h) || [], parts: curParts(W, u), coin: (n.cur && n.cur.coin) || null, nmT: (n.cur && n.cur.nmT) || 0 };
    if (refOn(W)) o.ref = { pol: refPol(n), camp: Math.round(n.refC || 0) };
    if (panOn(W)) o.pan = { I: panI(W, u), pol: n.panP || 'none', vax: (RL(W).pan.vax || {})[u] || 0, cd: (RL(W).pan.vaxCd || {})[u] || 0, ok: !!RL(W).pan.ok[u], cost: vaxCost(W, u), dose: doseCost(W, u) };
    if (climOn(W)) { let risk = 0, arc = 0; const hs = hexesOf(W, u); for (const h of hs) { if (seaRisk(h)) risk++; if (P[h].c && Math.abs(P[h].c[1]) >= 60) arc++; } o.clim = { acc: !!inAccord(W, u), risk, arc, n: hs.length }; }
    return o; }

  Object.assign(LISTED, { heavy: Object.fromEntries(Object.entries(HEAVY).map(([k, h]) => [k, h.cash || 0])), missile: MISSILE.cash, tank: TANK.cash, dome: DOME.cash, domeLv: [...DOME.lv.cash], outEst: OUTPOST.est.cash, outConv: OUTPOST.conv.cash });
  return { IDLE_D, idleN, taxParts, resvOf, resvHeld, nearSet, coreDays, LANDCAP, landCap, landRoom, landCapWhy, landCapOn, gVets, gCoaches, gTrainAt, gTrainCd, gTrainGain, _addCard: addCard, XC, decFx, riskAdj, LEGENDS, gOrd, GFOCUS, GFX, GHOST, fusionOn, fusionN, fusionMul, occUntil, OCC_H, WILD, wildStep, wildTaxF, ZONE, zoneOf, zoneCost, zonePop, zoneOn, SHOPS, shopsOn, FEST, festOn, festCost, CONVOY, tradesWith, ADV, advScore, BARE, bareFade, bareInfo, NEWB, newbOf, greenCost, ccState, ccGoal, coastOf, VAC, idleDrop, EXJROLE, EXRARE, EXNIGHT, EXLATE, WEXLIST, WEX, wexPay, jtN, EXGUILD, EXCT, EXJT, EXOWN, epOf, guildOf, guildF, ctList, ctName, ctPay, jtLinked, WWX, wwOn, wwOf, PIRATE, pirAt, pirPlan, pirSpawn, pirRaid, TALKS, PARAX, LANDX, modeWhy, CYBER, cyberOn, ftrP, scrN, routeTop, routeCapN, provCountN, RICHTAX, BIGUP, taxIncomeRaw, sizeShareW, GSC, GST, GK, gCond, gAvail, gTxt, gCost, gStoryDraw, gStoryAns, gStoryTick, realF, CRIT, DEPOS, depMap, depAt, depView, critHeld, critB, CUR, COIN, curV, curF, curName, curStep, curTarget, curParts, seasonInfo, seasonF, seasonNow, CLIM, climStep, climT, climDisF, seaRisk, seaLoss, inAccord, PAN, panStart, panStep, panEnd, panOn, panI, panPol, vaxCost, doseCost, REF, refAdd, refStep, refPol, realMine, DISRESP, disMag, GM2, gSquad, gNat, gBase, gUses, gEvT, gLocked, gExpect, gamesRun, gTable, govKm, SIZEUP, sizeOn, sizeShare, sizeCostH, ALLYCAP, allyCapOn, outPacts, sideOf, TPOP, tpOn, tpSync, GDPPX, LISTED, gdpPxOn, pricesFor, domeUpCash, heavyCost, TERMS, termsTxt, DETFIRE, detFireOn, ROFF_H, SPEC, specOf, specLvl, specCost, specSum, specTxt, COORD, CSG, CRUISE, csgOn, basesFor, coordF, EXLEAD, EXGEAR, EXGEARN, EXGEARFX, EXRIVAL, EXSKILL, EXROLES, EXSTORY, crewBonus, GUIDE, guideState, fastStart, catchF, CATCH, nearOutpost, LOYAL, mysteryPrize, MYST, softFx, pxRefresh, pxGdp, pxInc, PXH, seasRuleDelta, routeCost, blocStageCost, gainXP, LEGEND, legendLvl, legendPts, legendF, legendUsed, BOSSNUKE, whRestock, expedResolve, grandP, campAt, campPlan, campSpawn, campLoot, wgOn, WONDER_MAX, wonderCount, INFRA_LV, infraLv, infraF, infraDesc, progNeed, BOOST_CAP, boostSum, ARMOR, armorWhy, armorLv, armorOf, tankBatch, TANK, STEELUP, domeKm, domeCovers, STANDBY, sdOf, sdTroops, STORE, storeCaps, storeDeep, storeHours, storeUpkeep, popCap, gdpTarget, storeRoom, spoilSafe, spoilRate, storeOn, storeStep, MERC, HQ, SPACE, mercOn, hqLv, BATTER, batOf, batF, JOINT, jointSupport, supplyOn, OUTLV, SUPPLY, opLvl, supplyKm, supplyF, opUpCost, opUpCheck, provInfo, hexRaw, EXRISK, EXP, ARTS, expedCost, expedOdds, expLvl, trekMods, trekSpend, trekBack, trekDb, trekP, trekKind, FIN, finAdd, finSync, slVideo, vpRank, bacVal, crashPoint, crashAt, aidMissionMin, legacy, legacyCount, landCount, TALL, tallLvl, SLOT_LINES, DOMEFIX, domeFixCost, hasCoast, UPG, minL, lvlL, hasInfra, upCost, progCost, reserveCap, routesOf, routePay, routeCut, routeCost, routeOk, cdF, storeKeep, covertCheck, covertCost, covertLock, TAP, dirtyCost, warheadCost, PACT_CAUSE, RARE, rareCost, RES_SLOW, resSlow, TAXDRAG, taxDrag, fairOn, fairScore, liveScore, oldScore, keptAllies, FAIR, FAIR_FROM, covert, covertBegin, cipherIntel, nukeRogue, unrestF, spreadF, CONQ, garrison, conqList, AUTOBUY, autoUnit, autoBuyTick, MUN, munLeft, munRoom, gapF, hvScale, rName, ADMIN, VASSAL, COMEBACK, comebackTick, shieldOn, OUTPOST, outpostCheck, outpostCost, outpostDef, RUSH, CASINO, casinoMax, bjVal, rushTick, starterRoom, overPaused, adminCap, adminState, provAdmin, adminF, officeCost, vassalsOf, OVER, overTick, farLands, holdF, startStrict, startDist, ACH_TIER, ACH_XP, RANK_TAX, promoCash, achGrant, HEAVY, canHeavy, heavyCostTxt, domeLvl, domeMis, domeNuke, canDomeUp, nukeAccident, capMoveCost, canMoveCap, devLvl, devTotal, devCost, routeW, routeStart, tradeVal, gamesOn, gamesF, gamesRank, gamesEnd, disasterHit, foundRebel, breakAway, crisisOn, crisisGoal, crisisRank, crisisEnd, crisisGive, blocOf, sameBloc, blocCap, blocStageCost, blocGoalReward, blocGoalState, blocScore, blocTick, AIRBORNE, airborneOk, P, CN, land, sea, nbrs, pname, measure, pactWar, defending, hitRecently, maxMissiles, NTEST, oceanSite, oceanName, setLandTest, DOME, domeOn, domeEmp, canDome, getCard, orderMult, orderEdge, lawSlots, lawCost, wonderHolder, missionsFor, mReward, fxMul, fxAdd, tcap, STAGE_H, canDeal, bundleTxt, achCheck, rogue, ROGUE_AT, ROGUE_MIN, AI_AGGR_CAP, RELEASE, PROV_MAX, provCheck, BOOST_KEYS, boostTxt, DIRTY, canDirty, INSPECT, inspectFee, OVER, overAt, overstretch, BRIBE, bribeNeeded, bribePrice, bribeRecent, radOn, airBatch, navyBatch, aggrScale, rogueCheck, nuked, nukeF, canWarhead, canLaunch, warheadReady, WARHEAD, devAid, canStrike, bestGen, genF, streakMult, GARRISON, MISSILE, NUKE, GEN_TYPES, CHAINS, troopCap, soft, reach, attackPlan, kmBetween, world, mods, computeOwn, owner, hexesOf, rankOf, rankName, maxHex, R, atWar, warSince, pact, offered, others, wars, allies, traders, embargoed, sanctioned, oilF, cheap, power, score, isCoastal, hasCoast,
    noLimit: () => NOADM, effTax, routeDays: () => ROUTE_D, freeze, thaw, uwOwner, uwStage, puUpkeepH, warCostH, armyF, puF, budget, domeUpkeep, debtRatio, rating, interestRate, CREDIT, radClouds, PEACE_H, TREATY_BREAK, peaceSince, gdpTarget, taxIncome, spendPerTick, upkeep, production, consumption, popCap, prices, spreads, maxBorrow, LOYAL, loyalF, MGAME, mgPrize, mgFee, mgWait, mgShare, mgCheck, mgBegin, mgPay, MKT, mkOn, mktTick, mktDemand, mkRef, mkStock, mkLimit, mkLeft, mkUsed, mkRoomSell, emerRoom, emerUnit,
    recruitBatch, navyBatch, airBatch, spyCap, expandCost, settleCost, actCheck, researchCost, maxTrain, infraCost, fortCost, rallyCost, campaignCost, dailyGrant, left, expandTargets, startOk, hexAge, route, canAttack, defense, navalDefense, atkMult, atkCost, techF, moraleF,
    condOk, normalize, exec, tick, startEvent, applyEff, fmtT, log, news, note, touch, setRel, CARDS };
}
/*DSIM<*/
// ===== DUEL GAMES, SECOND SET: puzzle generation, the game rules and the scoring, shared by the server and the page. =====
// Every game here is deterministic: the page plays it and sends what the player did, and the server plays the same moves
// again to get the score. Only + - * / and square roots are used in the moving games, so both sides get the same numbers.
const DSIM = (() => {
  const TPS = 30, cl = (v, a, b) => Math.max(a, Math.min(b, v)), hyp = (x, y) => Math.sqrt(x * x + y * y), PI = 3.141592653589793;
  const r2 = x => Math.round(x * 100) / 100, r4 = x => Math.round(x * 10000) / 10000;
  const dsin = x => { x = x - Math.floor((x + PI) / (2 * PI)) * 2 * PI; if (x > PI / 2) x = PI - x; else if (x < -PI / 2) x = -PI - x; const q = x * x; return x * (1 - q / 6 * (1 - q / 20 * (1 - q / 42 * (1 - q / 72 * (1 - q / 110))))); };
  const dcos = x => dsin(x + PI / 2);
  const tri = p => { p = p - Math.floor(p); return p < .5 ? 4 * p - 1 : 3 - 4 * p; }; // a triangle wave, -1 to 1 and back
  const dec = s => typeof s === 'string' ? s.slice(0, 7600).split('.').filter(x => x !== '').slice(0, 3200).map(x => { const v = parseInt(x, 36); return isFinite(v) ? v : 0; }) : [];
  const enc = a => a.map(x => Math.round(x).toString(36)).join('.');
  const tf = (t, fast, slow) => cl(1 - (t - fast) / Math.max(1, slow - fast), 0, 1);
  const LI = { easy: 0, medium: 1, hard: 2 };
  const OPS = ['atc', 'bomb', 'convoy', 'signal', 'supply', 'spy', 'satellite', 'budget', 'rescue', 'tank'];
  const NAMES = { atc: 'an air traffic duel', bomb: 'a bomb disposal duel', convoy: 'a convoy duel', signal: 'a signals duel', supply: 'a supply lines duel', spy: 'a spot-the-spy duel', satellite: 'a satellite photo duel', budget: 'a budget duel', rescue: 'a rescue duel', tank: 'a gunnery duel' };
  const TITLES = { atc: 'Tower chief', bomb: 'Bomb squad ace', convoy: 'Admiral of the convoy', signal: 'Master of signals', supply: 'Quartermaster general', spy: 'Spycatcher', satellite: 'Eye in the sky', budget: 'Iron chancellor', rescue: 'Angel of the rooftops', tank: 'Master gunner' };

  // ---------- AIR TRAFFIC CONTROL ----------
  const ATC = { W: 320, H: 220, R: 11, lv: [{ n: 8, time: 40, sp: [.8, 1], k: 2 }, { n: 11, time: 42, sp: [.9, 1.2], k: 3 }, { n: 14, time: 45, sp: [1, 1.35], k: 3 }] };
  const atcMake = (L, r) => { const K = ATC.lv[L], pads = [{ x: 88, y: 152, k: 0 }, { x: 236, y: 70, k: 1 }, { x: 250, y: 176, k: 2 }].slice(0, K.k), planes = [], span = (K.time - 13) * TPS;
    for (let i = 0; i < K.n; i++) { const side = r.int(0, 4), sp = K.sp[0] + r() * (K.sp[1] - K.sp[0]); let x, y; if (side === 0) { x = -10; y = 20 + r() * 180; } else if (side === 1) { x = 330; y = 20 + r() * 180; } else if (side === 2) { x = 20 + r() * 280; y = -10; } else { x = 20 + r() * 280; y = 230; }
      const ax = 110 + r() * 100, ay = 70 + r() * 80, d = hyp(ax - x, ay - y); planes.push({ t: Math.round(i * span / K.n + r() * 40) + 20, x: r2(x), y: r2(y), hx: r4((ax - x) / d * sp), hy: r4((ay - y) / d * sp), sp: r4(sp), k: i < K.k ? i : r.int(0, K.k) }); }
    return { kind: 'atc', planes, pads, time: K.time, W: ATC.W, H: ATC.H, R: ATC.R }; };
  const atc = { w: 5,
    init: G => ({ tick: 0, p: G.planes.map(q => ({ s: 0, x: q.x, y: q.y, tx: 0, ty: 0, pad: -1, in: 0 })), landed: 0, crashed: 0, gone: 0, ev: [] }),
    done: (st, G) => st.tick >= G.time * TPS || st.p.every(p => p.s >= 5),
    step(st, G, cmds) { const t = st.tick;
      G.planes.forEach((q, i) => { const p = st.p[i]; if (p.s === 0 && t >= q.t) p.s = 1; });
      for (const c of cmds) { const p = st.p[c[1]], q = G.planes[c[1]]; if (!p || p.s < 1 || p.s > 4) continue;
        if (c[2] === 0) { const pad = G.pads[c[3]]; if (!pad || pad.k !== q.k) continue; p.s = 2; p.tx = pad.x; p.ty = pad.y; p.pad = c[3]; } else { p.s = 3; p.pad = -1; p.tx = cl(c[3], 8, G.W - 8); p.ty = cl(c[4], 8, G.H - 8); } }
      G.planes.forEach((q, i) => { const p = st.p[i];
        if (p.s === 1) { p.x += q.hx; p.y += q.hy; const inside = p.x > 0 && p.x < G.W && p.y > 0 && p.y < G.H; if (inside) p.in = 1; else if (p.in) { p.s = 7; st.gone++; st.ev.push({ k: 'gone', i, x: p.x, y: p.y }); } }
        else if (p.s === 2 || p.s === 3) { const dx = p.tx - p.x, dy = p.ty - p.y, d = hyp(dx, dy); if (d <= q.sp) { p.x = p.tx; p.y = p.ty; if (p.s === 2) { p.s = 5; st.landed++; st.ev.push({ k: 'land', i, x: p.x, y: p.y }); } else p.s = 4; } else { p.x += dx / d * q.sp; p.y += dy / d * q.sp; } } });
      for (let i = 0; i < st.p.length; i++) { const a = st.p[i]; if (a.s < 1 || a.s > 4) continue; for (let j = i + 1; j < st.p.length; j++) { const b = st.p[j]; if (b.s < 1 || b.s > 4) continue; if (hyp(a.x - b.x, a.y - b.y) < G.R) { a.s = 6; b.s = 6; st.crashed += 2; st.ev.push({ k: 'crash', i, j, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); break; } } }
      st.tick++; },
    result(st, G) { const n = G.planes.length; return { skill: cl((st.landed - .5 * st.crashed) / n, 0, 1), why: `${st.landed} of ${n} aircraft landed${st.crashed ? `, ${st.crashed} lost in collisions` : ''}${st.gone ? `, ${st.gone} left your airspace` : ''}` }; } };

  // ---------- NAVAL CONVOY ----------
  const CV = { W: 200, vy: 1.6, dx: 2.4, y0: 40, seg: 80, lv: [{ m: 13, p0: 150, p1: 240, a: 34 }, { m: 19, p0: 110, p1: 200, a: 46 }, { m: 25, p0: 80, p1: 160, a: 56 }] };
  const cvMake = (L, r) => { const K = CV.lv[L], time = 40, len = CV.y0 + time * TPS * CV.vy, ns = Math.ceil(len / CV.seg) + 6, lb = [], rb = [];
    for (let i = 0; i < ns; i++) { lb.push(i < 2 ? 10 : r.int(8, 40)); rb.push(i < 2 ? CV.W - 10 : CV.W - r.int(8, 40)); }
    const mines = [], crates = [], y1 = len - 70;
    for (let i = 0; i < K.m; i++) { const y = Math.round(230 + (y1 - 230) * (i + r() * .7) / K.m), a = r.int(0, K.a), x0 = r.int(52 + a, CV.W - 52 - a + 1); mines.push({ y, x0, a, per: r.int(K.p0, K.p1), ph: r.int(0, 400) }); }
    for (let i = 0; i < 8; i++) crates.push({ y: Math.round(190 + (y1 - 190) * (i + .2 + r() * .6) / 8), x: r() < .5 ? r.int(46, 78) : r.int(123, 155) });
    return { kind: 'convoy', lb, rb, mines, crates, time, W: CV.W, vy: CV.vy, y0: CV.y0, seg: CV.seg, len: Math.round(len) }; };
  const cvBank = (G, y) => { const f = y / G.seg, i = cl(Math.floor(f), 0, G.lb.length - 2), u = cl(f - i, 0, 1); return [G.lb[i] + (G.lb[i + 1] - G.lb[i]) * u, G.rb[i] + (G.rb[i + 1] - G.rb[i]) * u]; };
  const cvMineX = (m, tick) => m.x0 + m.a * tri((tick + m.ph) / m.per);
  const convoy = { w: 2,
    init: G => ({ tick: 0, x: G.W / 2, tx: G.W / 2, y: G.y0, hull: 3, got: 0, md: G.mines.map(() => 0), cd: G.crates.map(() => 0), ev: [] }),
    done: (st, G) => st.hull <= 0 || st.tick >= G.time * TPS,
    step(st, G, cmds) { for (const c of cmds) st.tx = cl(c[1], 0, G.W);
      const d = st.tx - st.x; st.x += cl(d, -CV.dx, CV.dx); st.y = G.y0 + st.tick * G.vy; const bk = cvBank(G, st.y); st.x = cl(st.x, bk[0] + 8, bk[1] - 8);
      G.mines.forEach((m, i) => { if (st.md[i] || m.y - st.y > 14 || st.y - m.y > 14) return; const mx = cvMineX(m, st.tick); if (hyp(mx - st.x, m.y - st.y) < 11) { st.md[i] = 1; st.hull--; st.ev.push({ k: 'mine', x: mx, y: m.y }); } });
      G.crates.forEach((c, i) => { if (st.cd[i] || c.y - st.y > 15 || st.y - c.y > 15) return; if (hyp(c.x - st.x, c.y - st.y) < 13) { st.cd[i] = 1; st.got++; st.ev.push({ k: 'crate', x: c.x, y: c.y }); } });
      st.tick++; },
    result(st, G) { const nc = G.crates.length, prog = cl((st.y - G.y0) / (G.len - G.y0), 0, 1);
      if (st.hull <= 0) return { skill: cl(.3 * prog * (.5 + .5 * st.got / nc), 0, .3), why: `sunk ${Math.round(prog * 100)}% of the way with ${st.got} of ${nc} crates` };
      if (prog < .98) return { skill: cl(.3 * prog * st.got / nc, 0, .3), why: `turned back ${Math.round(prog * 100)}% of the way with ${st.got} of ${nc} crates` };
      return { skill: cl(st.got / nc * (.5 + .5 * st.hull / 3) + .1 * st.hull / 3 * (1 - st.got / nc), 0, 1), why: `convoy through with ${st.hull} of 3 hull and ${st.got} of ${nc} supply crates` }; } };

  // ---------- ROOFTOP RESCUE ----------
  const RS = { H: 200, vx: 2, hx: 70, up: .105, g: .085, vmax: 2.6, ground: 186, r: 7, lv: [{ h0: 36, h1: 92, gun: .3, per: [100, 130] }, { h0: 40, h1: 108, gun: .5, per: [84, 116] }, { h0: 46, h1: 122, gun: .7, per: [70, 100] }] };
  const rsMake = (L, r) => { const K = RS.lv[L], time = 40, len = RS.hx + time * TPS * RS.vx, bs = [], guns = []; let x = 250;
    while (x < len - 170) { const w = r.int(46, 82), gap = r.int(56, 112), h = r.int(K.h0, K.h1 + 1); bs.push({ x, w, h, p: 0 }); if (r() < K.gun) guns.push({ x: x + w + Math.round(gap / 2), per: r.int(K.per[0], K.per[1] + 1), ph: r.int(0, 200) }); x += w + gap; }
    const idx = r.shuffle(bs.map((b, i) => i)).slice(0, Math.min(8, bs.length)); for (const i of idx) bs[i].p = 1;
    return { kind: 'rescue', bs, guns, time, H: RS.H, vx: RS.vx, hx: RS.hx, ground: RS.ground, len: Math.round(len), n: idx.length }; };
  const rsShellY = (G, gn, tick) => G.ground - 4 - ((tick + gn.ph) % gn.per) / gn.per * (G.ground - 14);
  const rescue = { w: 2,
    init: G => ({ tick: 0, y: 70, vy: 0, hold: 0, hull: 3, inv: 0, got: 0, pd: G.bs.map(() => 0), ev: [] }),
    done: (st, G) => st.hull <= 0 || st.tick >= G.time * TPS,
    step(st, G, cmds) { for (const c of cmds) st.hold = c[1] ? 1 : 0;
      st.vy = cl(st.vy + (st.hold ? -RS.up : RS.g), -RS.vmax, RS.vmax); st.y += st.vy; if (st.y < 10) { st.y = 10; if (st.vy < 0) st.vy = 0; } if (st.inv > 0) st.inv--;
      const wx = G.hx + st.tick * G.vx, hit = (x, y) => { if (st.inv <= 0) { st.hull--; st.inv = 45; st.ev.push({ k: 'hit', x, y }); } };
      if (st.y + RS.r > G.ground) { hit(wx, G.ground); st.y = G.ground - RS.r - 1; st.vy = -1.9; }
      for (let i = 0; i < G.bs.length; i++) { const b = G.bs[i]; if (wx + 10 <= b.x || wx - 10 >= b.x + b.w) continue; const roof = G.ground - b.h;
        if (st.y + RS.r > roof) { hit(wx, roof); st.y = roof - RS.r - 1; st.vy = -1.9; }
        else if (b.p && !st.pd[i] && wx > b.x + 4 && wx < b.x + b.w - 4 && roof - (st.y + RS.r) < 25) { st.pd[i] = 1; st.got++; st.ev.push({ k: 'save', x: wx, y: roof, i }); } }
      for (const gn of G.guns) { if (wx - gn.x > 10 || gn.x - wx > 10) continue; const sy = rsShellY(G, gn, st.tick); if (sy - st.y < 9 && st.y - sy < 9) hit(gn.x, sy); }
      st.tick++; },
    result(st, G) { const n = G.n || 1; if (st.hull <= 0) return { skill: cl(.35 * st.got / n, 0, .35), why: `shot down after rescuing ${st.got} of ${n}` };
      return { skill: cl(st.got / n * (.7 + .3 * st.hull / 3), 0, 1), why: `${st.got} of ${n} rescued, ${st.hull} of 3 hull left` }; } };

  function run(S, G, b, secs) { const inp = dec(b && b.in), st = S.init(G), w = S.w, maxT = Math.min(G.time * TPS, Math.round((secs + 2) * TPS)), end = cl(b && b.end != null ? Math.round(+b.end) || 0 : maxT, 0, maxT), cmds = [];
    for (let i = 0; i + w <= inp.length; i += w) cmds.push(inp.slice(i, i + w));
    for (let i = 0; i < cmds.length; i++) if (cmds[i][0] < 0 || cmds[i][0] > maxT || (i && cmds[i][0] < cmds[i - 1][0])) return null;
    let k = 0; while (st.tick < end && !S.done(st, G)) { const cur = []; while (k < cmds.length && cmds[k][0] <= st.tick) cur.push(cmds[k++]); S.step(st, G, cur); } return st; }

  // ---------- TANK GUNNERY ----------
  const TK = { W: 320, H: 200, g: .1, tx: 22, lv: [{ wind: .003, time: 70 }, { wind: .006, time: 65 }, { wind: .01, time: 60 }] };
  const tkMake = (L, r) => { const K = TK.lv[L], raw = []; let h = 150; for (let i = 0; i < 33; i++) { h = cl(h + (r() - .5) * 46, 92, 178); raw.push(h); }
    const ter = raw.map((v, i) => Math.round((raw[Math.max(0, i - 1)] + 2 * v + raw[Math.min(32, i + 1)]) / 4)); for (let i = 0; i < 5; i++) ter[i] = ter[2];
    const xs = []; let guard = 0; while (xs.length < 5 && guard++ < 400) { const x = r.int(104, 306); if (xs.every(q => Math.abs(q - x) >= 26)) xs.push(x); } while (xs.length < 5) xs.push(110 + xs.length * 40);
    const G = { kind: 'tank', ter, tg: xs.map(x => ({ x })), wind: xs.map(() => r4((r() * 2 - 1) * K.wind)), time: K.time, W: TK.W, H: TK.H };
    const reach = i => { for (let a = 20; a <= 80; a += 3) for (let p = 20; p <= 100; p += 2) if (tkShot(G, i, a, p).pts > .85) return true; return false; }; // every target can be hit: one hidden behind a ridge is moved
    for (let i = 0; i < 5; i++) for (let k = 0; k < 14 && !reach(i); k++) { const x = r.int(104, 306); if (G.tg.every((q, j) => j === i || Math.abs(q.x - x) >= 22)) G.tg[i].x = x; }
    return G; };
  const tkY = (G, x) => { const f = cl(x, 0, G.W) / 10, i = cl(Math.floor(f), 0, 31), u = f - i; return G.ter[i] + (G.ter[i + 1] - G.ter[i]) * u; };
  function tkShot(G, i, a, p) { a = cl(Math.round(a), 5, 85); p = cl(Math.round(p), 20, 100); const ang = a * PI / 180, v = 1.6 + p * .07, w = G.wind[i] || 0, tg = G.tg[i], ty = tkY(G, tg.x) - 4;
    let x = TK.tx + dcos(ang) * 11, y = tkY(G, TK.tx) - 8 - dsin(ang) * 11, vx = dcos(ang) * v, vy = -dsin(ang) * v, out = false, best = 1e9; const path = [[x, y]];
    for (let n = 0; n < 1200; n++) { vx += w; vy += TK.g; x += vx; y += vy; path.push([x, y]); const d = hyp(x - tg.x, y - ty); if (d < best) best = d; if (x < -4 || x > G.W + 4) { out = true; break; } if (y >= tkY(G, x)) break; if (best <= 7) break; }
    const d = best <= 7 ? Math.min(best, hyp(x - tg.x, y - ty)) : hyp(x - tg.x, y - ty); return { path, x, y, d, out, hit: best <= 7, pts: out ? 0 : cl(1 - (d - 7) / 46, 0, 1) }; }
  function tkScore(G, b, secs) { const sh = Array.isArray(b.shots) ? b.shots.slice(0, 5) : []; let last = 0, sum = 0, hits = 0;
    for (let i = 0; i < sh.length; i++) { const t = +sh[i].t; if (!(t >= last + .5) || t > secs + 1.5) return { skill: 0, why: 'the shots did not add up' }; last = t; const s = tkShot(G, i, +sh[i].a || 0, +sh[i].p || 0); sum += s.pts; if (s.hit) hits++; }
    if (hits === 5 && last < 7) return { skill: 0, why: 'too fast to be real' };
    return { skill: cl(sum / 5 * (.88 + .12 * tf(last, 18, G.time)), 0, 1), why: sh.length ? `${hits} direct hit${hits === 1 ? '' : 's'} from ${sh.length} shot${sh.length === 1 ? '' : 's'}` : 'no shot was fired' }; }

  // ---------- BOMB DISPOSAL ----------
  const BCOL = ['red', 'blue', 'yellow', 'green', 'white'], BM = [{ b: 2, w: 4, time: 60, g: 1, dir: 0 }, { b: 3, w: 5, time: 75, g: 2, dir: 1 }, { b: 3, w: 6, time: 85, g: 3, dir: 1 }];
  const bombMake = (L, r) => { const K = BM[L], pool = r.shuffle(['led', 'str']), xc = r.int(0, 5), groups = K.g === 1 ? [pool[0]] : K.g === 2 ? pool : r.shuffle(['led', 'str', 'c' + xc]), bombs = [];
    for (let i = 0; i < K.b; i++) { const wires = []; for (let j = 0; j < K.w; j++) wires.push({ c: r.int(0, 5), s: r() < .32 ? 1 : 0 }); if (!wires.some(w => w.s)) wires[r.int(0, K.w)].s = 1;
      bombs.push({ wires, led: r() < .75 ? wires[r.int(0, K.w)].c : r.int(0, 5), serial: r.int(1000, 10000) }); }
    const T = { led: 'wires the same colour as the warning light', str: 'striped wires' }, nm = g => T[g] || `${BCOL[+g.slice(1)]} wires`, ord = ['First', 'Then', 'After that'];
    const rules = groups.map((g, i) => `${ord[i]} cut the ${nm(g)}.`).concat(['Cut every other wire last.', K.dir ? 'Inside each step: left to right if the serial number is odd, right to left if it is even.' : 'Inside each step, work from left to right.']);
    return { kind: 'bomb', bombs, groups, dir: K.dir, rules, time: K.time }; };
  const bombOrder = (G, bi) => { const B = G.bombs[bi], rev = G.dir && B.serial % 2 === 0, gi = w => { for (let k = 0; k < G.groups.length; k++) { const g = G.groups[k]; if (g === 'led' ? w.c === B.led : g === 'str' ? !!w.s : w.c === +g.slice(1)) return k; } return G.groups.length; };
    return B.wires.map((w, i) => [gi(w), rev ? -i : i, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]); };
  const bombInit = G => ({ cur: 0, k: 0, strikes: 0, bs: 0, cut: {}, defused: 0, boom: 0, okCuts: 0 });
  function bombCut(st, G, i) { if (st.cur >= G.bombs.length) return 'over'; const ord = bombOrder(G, st.cur); i = Math.round(+i); if (!(i >= 0 && i < ord.length) || st.cut[i]) return 'skip';
    if (ord[st.k] === i) { st.cut[i] = 1; st.k++; st.okCuts++; if (st.k >= ord.length) { st.defused++; st.cur++; st.k = 0; st.bs = 0; st.cut = {}; return 'defused'; } return 'ok'; }
    st.strikes++; st.bs++; if (st.bs >= 3) { st.boom++; st.cur++; st.k = 0; st.bs = 0; st.cut = {}; return 'boom'; } return 'bad'; }
  function bombScore(G, b, secs) { const cuts = Array.isArray(b.cuts) ? b.cuts.slice(0, 80) : [], st = bombInit(G); let last = 0;
    for (const c of cuts) { const t = +c.t; if (!(t >= last + .12) || t > secs + 1.5) return { skill: 0, why: 'the cuts did not add up' }; last = t; bombCut(st, G, c.i); }
    const B = G.bombs.length, W = G.bombs[0].wires.length; if (st.defused === B && last < B * W * .45) return { skill: 0, why: 'too fast to be real' };
    const part = st.cur < B ? st.k / W * .5 : 0;
    return { skill: cl((st.defused + part) / B * (.6 + .4 * tf(last, B * W * 1.6, G.time)) - .06 * st.strikes, 0, 1), why: `${st.defused} of ${B} bombs defused${st.boom ? `, ${st.boom} went off` : ''}${st.strikes ? `, ${st.strikes} wrong cut${st.strikes === 1 ? '' : 's'}` : ''}` }; }

  // ---------- SIGNAL INTERCEPT ----------
  const SG = [{ n: 4, ph: 0, time: 50 }, { n: 5, ph: 0, time: 50 }, { n: 5, ph: 1, time: 60 }];
  const sigMake = (L, r) => { const K = SG[L], sig = []; for (let i = 0; i < K.n; i++) sig.push({ f: r.int(8, 93), a: r.int(15, 96), p: K.ph ? r.int(0, 100) : 0 }); return { kind: 'signal', sig, ph: K.ph, time: K.time }; };
  const sigErr = (G, s, v) => { const pd = Math.abs((v[2] || 0) - s.p), pc = Math.min(pd, 100 - pd); return Math.max(0, Math.abs(v[0] - s.f) - 2) + Math.max(0, Math.abs(v[1] - s.a) - 2) + (G.ph ? Math.max(0, pc - 3) : 0); };
  const sigPts = (G, s, v) => cl(1 - sigErr(G, s, v) / 28, 0, 1);
  function sigScore(G, b, secs) { const L = Array.isArray(b.locks) ? b.locks.slice(0, G.sig.length) : []; let last = 0, sum = 0;
    for (let i = 0; i < L.length; i++) { const t = +L[i].t, v = (Array.isArray(L[i].v) ? L[i].v : []).slice(0, 3).map(x => cl(Math.round(+x) || 0, 0, 100)); if (!(t >= last + .5) || t > secs + 1.5) return { skill: 0, why: 'the locks did not add up' }; last = t; sum += sigPts(G, G.sig[i], v); }
    const n = G.sig.length; if (L.length === n && sum > n - .01 && last < n * 1.6) return { skill: 0, why: 'too fast to be real' };
    return { skill: cl(sum / n * (.75 + .25 * tf(last, n * 4, G.time)), 0, 1), why: L.length ? `${L.length} of ${n} signals locked, ${Math.round(sum / L.length * 100)}% match on average` : 'no signal was locked' }; }

  // ---------- SUPPLY LINES ----------
  const SU = { W: 300, H: 190, km: 4, lv: [{ n: 7, time: 50 }, { n: 9, time: 60 }, { n: 12, time: 70 }] };
  const supMake = (L, r) => { const K = SU.lv[L], pts = []; let guard = 0; while (pts.length < K.n && guard++ < 4000) { const x = r.int(24, SU.W - 23), y = r.int(24, SU.H - 23); if (pts.every(q => hyp(q.x - x, q.y - y) >= 38)) pts.push({ x, y }); }
    return { kind: 'supply', pts, time: K.time, W: SU.W, H: SU.H, km: SU.km }; };
  const supLen = (G, a, b) => hyp(G.pts[a].x - G.pts[b].x, G.pts[a].y - G.pts[b].y) * G.km;
  function supMst(G) { const n = G.pts.length, inT = [true], d = G.pts.map((p, i) => supLen(G, 0, i)); let tot = 0; for (let k = 1; k < n; k++) { let bi = -1; for (let i = 0; i < n; i++) if (!inT[i] && (bi < 0 || d[i] < d[bi])) bi = i; inT[bi] = true; tot += d[bi]; for (let i = 0; i < n; i++) if (!inT[i]) d[i] = Math.min(d[i], supLen(G, bi, i)); } return tot; }
  function supEval(G, edges) { const n = G.pts.length, par = G.pts.map((p, i) => i), find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; }, seen = {}; let len = 0, cnt = 0;
    for (const e of (edges || []).slice(0, 40)) { const a = Math.round(+e[0]), b = Math.round(+e[1]); if (!(a >= 0 && a < n && b >= 0 && b < n) || a === b) continue; const key = a < b ? a + '-' + b : b + '-' + a; if (seen[key]) continue; seen[key] = 1; len += supLen(G, a, b); cnt++; par[find(a)] = find(b); }
    const root = find(0); let reach = 0; for (let i = 0; i < n; i++) if (find(i) === root) reach++; return { len, cnt, reach, all: reach === n }; }
  function supScore(G, b, secs) { const E = supEval(G, Array.isArray(b.e) ? b.e : []), n = G.pts.length, mst = supMst(G), t = cl(+b.t || secs, 0, secs + 1.5);
    if (!E.all) return { skill: cl(.3 * (E.reach - 1) / (n - 1), 0, .3), why: `${E.reach - 1} of ${n - 1} cities linked to the capital` };
    if (t < n * .5) return { skill: 0, why: 'too fast to be real' };
    const ratio = mst / Math.max(mst, E.len), q = cl((ratio - .7) / .3, 0, 1);
    return { skill: cl((.35 + .65 * q) * (.85 + .15 * tf(t, n * 2.2, G.time)), 0, 1), why: `every city linked with ${Math.round(E.len).toLocaleString('en-US')} km of road (the least possible is ${Math.round(mst).toLocaleString('en-US')} km)` }; }

  // ---------- SPOT THE SPY ----------
  const SP = { W: 320, H: 200, hat: ['red', 'blue', 'yellow', 'green', 'black'], coat: ['grey', 'brown', 'navy', 'olive', 'maroon'], item: ['nothing', 'a briefcase', 'an umbrella', 'a backpack'], lv: [{ r: 5, n0: 8, n1: 14, time: 45 }, { r: 6, n0: 10, n1: 20, time: 50 }, { r: 6, n0: 14, n1: 26, time: 55 }] };
  const spyMake = (L, r) => { const K = SP.lv[L], rounds = [];
    for (let k = 0; k < K.r; k++) { const n = Math.round(K.n0 + (K.n1 - K.n0) * k / (K.r - 1)), T = [r.int(0, 5), r.int(0, 5), r.int(0, 4)], figs = [], tg = r.int(0, n);
      for (let i = 0; i < n; i++) { let a; if (i === tg) a = T.slice(); else { let g = 0; do { a = [r.int(0, 5), r.int(0, 5), r.int(0, 4)]; if (r() < .6) { const keep = r.int(0, 3); a = T.slice(); const ch = r() < .5 || keep === 0 ? [keep] : [keep, (keep + 1) % 3]; for (const c of ch) a[c] = (T[c] + 1 + r.int(0, c === 2 ? 3 : 4)) % (c === 2 ? 4 : 5); } } while (a[0] === T[0] && a[1] === T[1] && a[2] === T[2] && g++ < 20); if (a[0] === T[0] && a[1] === T[1] && a[2] === T[2]) a[0] = (a[0] + 1) % 5; }
        figs.push({ x0: r4(r()), y: r.int(78, 186), v: r.int(320, 760), h: a[0], c: a[1], it: a[2] }); }
      rounds.push({ figs, tg }); }
    return { kind: 'spy', rounds, time: K.time, W: SP.W, H: SP.H }; };
  const spyPos = (f, tk) => { const p = f.x0 + tk / f.v, q = p - Math.floor(p); return { x: 160 + 144 * tri(p), dir: q < .5 ? 1 : -1 }; };
  const spyDesc = f => `${SP.hat[f.h][0].toUpperCase() + SP.hat[f.h].slice(1)} hat, ${SP.coat[f.c]} coat, carrying ${SP.item[f.it]}`;
  function spyScore(G, b, secs) { const taps = Array.isArray(b.taps) ? b.taps.slice(0, 60) : [], R = G.rounds.length; let last = 0, cur = 0, found = 0, wrong = 0;
    for (const tp of taps) { const t = +tp.t; if (!(t >= last + .15) || t > secs + 1.5) return { skill: 0, why: 'the taps did not add up' }; last = t; if (cur >= R || Math.round(+tp.r) !== cur) continue; if (Math.round(+tp.i) === G.rounds[cur].tg) { found++; cur++; } else wrong++; }
    if (found === R && last < R * .7) return { skill: 0, why: 'too fast to be real' };
    return { skill: cl(found / R * (.7 + .3 * tf(last, R * 2.2, G.time)) - .07 * wrong, 0, 1), why: `${found} of ${R} spies caught${wrong ? `, ${wrong} wrong arrest${wrong === 1 ? '' : 's'}` : ''}` }; }

  // ---------- SATELLITE PHOTO ----------
  const SAT = { W: 300, H: 190, lv: [{ d: 5, n: 22 }, { d: 6, n: 27 }, { d: 7, n: 32 }] };
  const satMake = (L, r) => { const K = SAT.lv[L], objs = []; let guard = 0;
    while (objs.length < K.n && guard++ < 6000) { const x = r.int(18, SAT.W - 17), y = r.int(18, SAT.H - 17); if (objs.every(o => hyp(o.x - x, o.y - y) >= 29)) objs.push({ k: r.int(0, 8), x, y, r: r.int(0, 4), c: r.int(0, 3) }); }
    const pick = r.shuffle(objs.map((o, i) => i)).slice(0, K.d), diffs = pick.map(i => { const o = objs[i]; let m = r.int(0, 4); if (m === 3 && (o.k === 3 || o.k === 6 || o.k === 7)) m = 1; return { i, m, dx: (r() < .5 ? -1 : 1) * r.int(8, 12), dy: (r() < .5 ? -1 : 1) * r.int(6, 10) }; });
    return { kind: 'satellite', objs, diffs, sd: r.int(1, 1e9), time: 60, W: SAT.W, H: SAT.H }; };
  function satScore(G, b, secs) { const F = Array.isArray(b.f) ? b.f.slice(0, 60) : [], D = G.diffs.length, got = {}; let last = 0, n = 0, wrong = 0;
    for (const x of F) { const t = +x.t, j = Math.round(+x.j); if (!(t >= last + .15) || t > secs + 1.5) return { skill: 0, why: 'the taps did not add up' }; last = t; if (j >= 0 && j < D) { if (!got[j]) { got[j] = 1; n++; } } else wrong++; }
    if (n === D && last < D * .8) return { skill: 0, why: 'too fast to be real' };
    return { skill: cl(n / D * (.7 + .3 * tf(last, D * 2.5, G.time)) - .05 * wrong, 0, 1), why: `${n} of ${D} changes spotted${wrong ? `, ${wrong} false alarm${wrong === 1 ? '' : 's'}` : ''}` }; }

  // ---------- BUDGET BALANCE ----------
  const BG = { names: ['Defense', 'Health', 'Education', 'Science', 'Roads', 'Police', 'Energy', 'Farming'], lv: [{ r: 4, m: 3, c: 0, time: 60 }, { r: 5, m: 4, c: 1, time: 70 }, { r: 5, m: 4, c: 2, time: 80 }] };
  const bgMake = (L, r) => { const K = BG.lv[L], rounds = [];
    for (let k = 0; k < K.r; k++) { const nm = r.shuffle(BG.names.slice()).slice(0, K.m), v = nm.map(() => 5 * r.int(4, 21)), cons = [];
      if (K.c >= 2) { v[1] = 5 * r.int(3, 10); v[0] = 2 * v[1]; cons.push(['dbl', 0, 1]); }
      if (K.c >= 1) { const a = K.m - 2, b = K.m - 1; if (v[a] === v[b]) v[a] += 5; cons.push(v[a] > v[b] ? ['ge', a, b] : ['ge', b, a]); }
      const mins = v.map(x => Math.max(5, x - 5 * r.int(1, 5))), maxs = v.map(x => x + 5 * r.int(1, 6));
      rounds.push({ nm, mins, maxs, cons, rev: v.reduce((s, x) => s + x, 0) }); }
    return { kind: 'budget', rounds, time: K.time }; };
  const bgConTxt = (R, c) => c[0] === 'dbl' ? `${R.nm[c[1]]} must get exactly double ${R.nm[c[2]]}.` : `${R.nm[c[1]]} must get more than ${R.nm[c[2]]}.`;
  const bgConOk = (c, v) => c[0] === 'dbl' ? v[c[1]] === 2 * v[c[2]] : v[c[1]] > v[c[2]];
  const bgOk = (R, v) => Array.isArray(v) && v.length === R.nm.length && v.every((x, i) => x === Math.round(x) && x % 5 === 0 && x >= R.mins[i] && x <= R.maxs[i]) && v.reduce((s, x) => s + x, 0) === R.rev && R.cons.every(c => bgConOk(c, v));
  function bgScore(G, b, secs) { const A = Array.isArray(b.r) ? b.r.slice(0, G.rounds.length) : [], N = G.rounds.length; let last = 0, ok = 0;
    for (let i = 0; i < A.length; i++) { const t = +A[i].t; if (!(t >= last + .4) || t > secs + 1.5) return { skill: 0, why: 'the budgets did not add up' }; last = t; if (bgOk(G.rounds[i], (A[i].v || []).map(x => +x))) ok++; else break; }
    if (ok === N && last < N * 1.2) return { skill: 0, why: 'too fast to be real' };
    return { skill: cl(ok / N * (.6 + .4 * tf(last, N * 5, G.time)), 0, 1), why: `${ok} of ${N} budgets balanced${ok === N ? ` in ${Math.round(last)} s` : ''}` }; }

  const SIMS = { atc, convoy, rescue };
  function make(op, lvl, r) { const L = LI[lvl] == null ? 1 : LI[lvl]; const pub = op === 'atc' ? atcMake(L, r) : op === 'convoy' ? cvMake(L, r) : op === 'rescue' ? rsMake(L, r) : op === 'tank' ? tkMake(L, r) : op === 'bomb' ? bombMake(L, r) : op === 'signal' ? sigMake(L, r) : op === 'supply' ? supMake(L, r) : op === 'spy' ? spyMake(L, r) : op === 'satellite' ? satMake(L, r) : op === 'budget' ? bgMake(L, r) : null;
    if (!pub) throw new Error('Unknown game.'); pub.lvl = lvl; return { secret: pub, pub }; }
  function score(op, G, b, secs) { b = b || {};
    if (SIMS[op]) { const st = run(SIMS[op], G, b, secs); if (!st) return { skill: 0, why: 'the moves did not add up' }; return SIMS[op].result(st, G); }
    if (op === 'tank') return tkScore(G, b, secs); if (op === 'bomb') return bombScore(G, b, secs); if (op === 'signal') return sigScore(G, b, secs); if (op === 'supply') return supScore(G, b, secs);
    if (op === 'spy') return spyScore(G, b, secs); if (op === 'satellite') return satScore(G, b, secs); if (op === 'budget') return bgScore(G, b, secs); return { skill: 0, why: 'unknown game' }; }
  return { TPS, OPS, NAMES, TITLES, make, score, SIMS, enc, dec, dsin, dcos, tri, hyp, cvBank, cvMineX, rsShellY, RS, CV, tkY, tkShot, TK, BCOL, bombOrder, bombInit, bombCut, sigErr, sigPts, supLen, supMst, supEval, SP, spyPos, spyDesc, bgConTxt, bgConOk, bgOk };
})();
/*>DSIM*/
return { ANIMALS, DSIM, SX, SXK, sxStep, sxIndex, sxPrice, EXSCN, EXMAP, TREK, CAMP, WARGAME, HV_TIER, DEBT_PROPOSE_MAX, UWONDERS, UW, GRAND, GRAND_TIER, GRANDC, grandP, PUNITS, WARCOST, ARMYUP, COSMETICS, CHAMP_COLORS, CHAMP_COLOR_NAMES, isChampion, HONORS, honorOf, Core, DISARM, NUKEACC, CAPMOVE, DEV, GAMES, DISASTER, REBEL, CRISIS, CRISES, BLOC, BPROJ, LAWS, WONDERS, EXPEDS, MISSIONS, ACH, FLAG_LAYOUTS, FLAG_EMBLEMS, FLAG_COLORS, FLAG_HEX, flagSVG, AUTO_TAX, CHAINS, NUKE, WARHEAD, GEN_TYPES, MIN, HOUR, TICK, TICKS_PER_YEAR, RES, TYPE, CAPP, RANKS, GOV, COLORS, ACTS, DEFCFG, DEFBUDGET, EFFKEYS, COVERT, RESOLUTIONS, EVENTS, money, moneyS, num, clamp };
});
