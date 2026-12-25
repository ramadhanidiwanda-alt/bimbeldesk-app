import { MailketingError,emailEnvelopeSchema,type EmailEnvelope,type EmailTransport } from './mailketing.js';

/** Fake email for local machines and tests. Never touches the network. */
export class FakeEmail implements EmailTransport {
  readonly terkirim:Array<EmailEnvelope&{messageId:string}>=[];
  /** Set by tests to force a specific outcome on the next send. */
  gagalBerikutnya:MailketingError['outcome']|null=null;
  private seq=0;

  async kirim(raw:EmailEnvelope) {
    const v=emailEnvelopeSchema.safeParse(raw);
    if(!v.success)throw new MailketingError('MAILKETING_ENVELOPE_INVALID','not_sent');
    if(this.gagalBerikutnya){const o=this.gagalBerikutnya;this.gagalBerikutnya=null;throw new MailketingError(`FAKE_${o.toUpperCase()}`,o);}
    const messageId=`fake-email-${++this.seq}`;
    this.terkirim.push({...v.data,messageId});
    return {messageId};
  }
}
