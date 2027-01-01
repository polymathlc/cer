// Made-up questions for the deploy workflow's live check, in the shape the CER bank keeps them.
// The live check never touches his questions, rounds or lessons.
const t = (id, content, more = {}) => ({ id, type: 'text', content, ...more });
export const SELF_TEST_BANK = Object.freeze({
  'st-towel': { topic: 'Water', blocks: [t('1', '<p>Mei hung a wet towel in the sun. After two hours the towel was dry.</p>'), t('2', '<p>Explain why the towel became dry.</p>', { part: 'a', marks: 2 }),
    { id: '3', type: 'openLines', lines: 4 }, { id: '4', type: 'answer', claim: 'The water in the towel evaporated.', evidence: '', reasoning: 'The water in the towel gained heat from the surroundings and evaporated to become water vapour.' }] },
  'st-ice': { topic: 'Heat', blocks: [t('1', 'A metal spoon and a wooden spoon were left in a bowl of ice water for ten minutes.'), t('2', 'Explain why the metal spoon felt colder than the wooden spoon when touched.', { marks: 2 }),
    { id: '3', type: 'plainanswer', content: 'Metal is a better conductor of heat than wood. The hand loses heat faster to the metal spoon than to the wooden spoon.' }] },
  'st-bulb': { topic: 'Electrical System', blocks: [t('1', 'Two bulbs are connected in series to one battery. One of the bulbs fuses.'), t('2', 'What happens to the other bulb? Explain your answer.', { marks: 2 }),
    { id: '3', type: 'plainanswer', content: 'The other bulb does not light up. There is a gap in the circuit, so the circuit is open and electric current cannot flow through the other bulb.' }] },
  'st-plant': { topic: 'Photosynthesis', blocks: [t('1', 'A potted plant was kept in a dark cupboard for five days. Its leaves were then tested for starch and no starch was found.'), t('2', 'Explain why there was no starch in the leaves.', { marks: 2 }),
    { id: '3', type: 'plainanswer', content: 'There was no light in the cupboard, so the plant could not photosynthesise to make food. The starch stored in the leaves was used up.' }] },
  'st-slide': { topic: 'Forces', blocks: [t('1', 'A box was pushed along a carpet and then along a smooth floor with the same force.'), t('2', 'Explain why the box moved a longer distance on the smooth floor.', { marks: 2 }),
    { id: '3', type: 'plainanswer', content: 'The smooth floor is less rough than the carpet, so there is less friction between the box and the floor. Less friction slows the box down less, so it moves further.' }] },
  'st-lungs': { topic: 'Respiratory System', blocks: [t('1', 'A boy ran for ten minutes. His breathing rate went up.'), t('2', 'Explain why his breathing rate went up when he ran.', { marks: 2 }),
    { id: '3', type: 'plainanswer', content: 'His muscles needed more energy, so his body needed to take in more oxygen and remove more carbon dioxide at a faster rate.' }] },
  'st-mirror': { topic: 'Water', blocks: [t('1', 'After a hot shower, tiny water droplets were seen on the bathroom mirror.'), { id: '1b', type: 'image', url: 'https://polymathlc.com.sg/student/assets/app-icons/icon-192.png', caption: 'The sign on the bathroom door' }, t('2', 'Explain how the water droplets were formed on the mirror.', { marks: 2 }),
    { id: '3', type: 'plainanswer', content: 'The warm water vapour in the air touched the cooler surface of the mirror, lost heat and condensed into tiny water droplets.' }] },
  'st-seed': { topic: 'Plant Reproduction', blocks: [t('1', 'The fruit of a plant has a fibrous husk that traps air. The plant grows by the sea.'), t('2', 'How are the seeds of this plant dispersed? Explain your answer.', { marks: 2 }),
    { id: '3', type: 'plainanswer', content: 'By water. The fibrous husk traps air, which helps the fruit to float on water, so it can be carried away from the parent plant.' }] },
});
