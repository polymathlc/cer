// A stand-in for the live shared rules, with the protections that are installed on
// mathgen--app added by their own tools. The live file is only ever read by CI on main.
import { LIVE_RULE } from './cer-live-server-rules.mjs';
import { addEnquiryRules } from './enquiry-rules.mjs';
import { addOnlineRules } from './online-rules.mjs';
import { addCsRules } from './cs-rules.mjs';
import { addTrialRules } from './trial-rules.mjs';
import { addOfficeRules } from './office-rules.mjs';
import { addPrivateDataRules } from './private-data-rules.mjs';

export const baseRules = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {${LIVE_RULE}
    // BEGIN permanent-student-question-history-v1
    function isPermanentStudentHistoryPath() { return false; }
    match /{document=**} {
      allow read, write: if !isPermanentStudentHistoryPath() && !isLiveServerPath();
    }
  }
}
`;
export const liveLikeRules = [addEnquiryRules, addOnlineRules, addCsRules, addTrialRules, addOfficeRules, addPrivateDataRules]
  .reduce((source, add) => add(source), baseRules);
