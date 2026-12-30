export const profiles = [
  ['amara','Amara','Warm Nigerian English, conversational and confident for brand stories'],
  ['kola','Kola','Deep Nigerian English with measured pauses for documentaries'],
  ['iris','Iris','Soft British English with a restrained pace for luxury campaigns'],
  ['arthur','Arthur','Clear British English with crisp diction for explainers'],
  ['jade','Jade','Bright American English with quick phrasing for social video'],
  ['west','West','Resonant American English with dramatic pauses for trailers'],
  ['lea','Léa','Warm French with a natural rhythm for lifestyle videos'],
  ['malik','Malik','Expressive French with an upbeat pace for promos'],
] as const
export type VoiceId=typeof profiles[number][0]
export const speechLimit=1200
export const speechCredits=250
