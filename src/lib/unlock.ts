import type { Json } from "@/integrations/supabase/types";
import { DOCUMENT_TITLES } from "@/lib/agreementCore";
import { FormErrors, OfferView, ParticipationForm, participationPayload, validateParticipation } from "@/lib/participation";

// The Unlock Idea request: a participant proposes how they would take part (co-founder, equity holder, investor or
// contractor) and on what terms, accepts the founder's confidentiality terms (NDA) and the platform terms, and only
// then sends it. The database (request_idea_unlock) checks the same rules again.

export const MIN_UNLOCK_MESSAGE = 20;

// The participant must say what they bring and what they expect; the proposal message is optional elsewhere.
export const validateUnlock = (form: ParticipationForm): FormErrors => {
  const errors = validateParticipation(form);
  if (!errors.message && form.message.trim().length < MIN_UNLOCK_MESSAGE) {
    errors.message = `Tell the founder what you would contribute and what you expect (at least ${MIN_UNLOCK_MESSAGE} characters)`;
  }
  return errors;
};

// What the participant is proposing, in the form the proposal views use.
export const unlockOffer = (form: ParticipationForm): OfferView => {
  const p = participationPayload(form);
  return { participationType: p.participation_type, amount: p.amount, equity: p.equity, terms: p.terms };
};

export interface Acknowledgements { nda: boolean; nonBinding: boolean; platformTerms: boolean }
export const noAcknowledgements = (): Acknowledgements => ({ nda: false, nonBinding: false, platformTerms: false });
export const allAcknowledged = (a: Acknowledgements) => a.nda && a.nonBinding && a.platformTerms;

// The arguments of request_idea_unlock(). `_accept_terms` is only true when every box was ticked.
export const unlockArgs = (ideaId: string, form: ParticipationForm, ndaVersion: string, acks: Acknowledgements) => {
  const p = participationPayload(form);
  return {
    _idea_id: ideaId,
    _participation_type: p.participation_type,
    _amount: p.amount,
    _equity: p.equity,
    _terms: p.terms as unknown as Json,
    _message: form.message.trim(),
    _nda_version: ndaVersion,
    _accept_terms: allAcknowledged(acks),
  };
};

// What happens after sending, in plain words, for the review step.
export const nextSteps = (form: ParticipationForm): string[] => [
  "The founder reads your request and can accept it, decline it or send you a counter-proposal with different terms.",
  "If your request is accepted, the detailed pitch and its confidential materials unlock for you straight away.",
  `Accepting also prepares a ${DOCUMENT_TITLES[form.type]} for you both to review and sign.`,
  "Nothing is agreed, and no equity, ownership, payment or other obligation exists, until you have both signed that agreement.",
];
