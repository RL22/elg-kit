/**
 * CRM-neutral boundary: the demo only knows these shapes. A real integration would
 * implement CrmAdapter; only the in-memory version exists.
 */

/** Ids kept from the tracked link that brought the visitor. */
export interface Attribution {
  releaseId: string;
  postId: string;
  member: string;
  clickId: string;
}

export interface Contact {
  id: string;
  name: string;
  email: string;
}

export interface Opportunity {
  id: string;
  contactId: string;
  /** null when the request did not arrive through a counted tracked link. */
  source: Attribution | null;
  createdAt: string;
}

export interface CrmAdapter {
  /** One contact per email address. */
  upsertContact(input: { name: string; email: string }): Promise<Contact>;
  /** One opportunity per contact and post, so a double submit is not counted twice. */
  createOpportunity(input: { contactId: string; source: Attribution | null }): Promise<Opportunity>;
  listContacts(): Promise<Contact[]>;
  listOpportunities(): Promise<Opportunity[]>;
}

export class InMemoryCrm implements CrmAdapter {
  private contacts: Contact[] = [];
  private opportunities: Opportunity[] = [];

  async upsertContact({ name, email }: { name: string; email: string }): Promise<Contact> {
    const key = email.trim().toLowerCase();
    let contact = this.contacts.find((c) => c.email === key);
    if (!contact) {
      contact = {
        id: `contact-${this.contacts.length + 1}`,
        name: name.trim(),
        email: key,
      };
      this.contacts.push(contact);
    }
    return contact;
  }

  async createOpportunity(input: { contactId: string; source: Attribution | null }) {
    let opportunity = this.opportunities.find(
      (o) => o.contactId === input.contactId && o.source?.postId === input.source?.postId,
    );
    if (!opportunity) {
      opportunity = {
        id: `opp-${this.opportunities.length + 1}`,
        ...input,
        createdAt: new Date().toISOString(),
      };
      this.opportunities.push(opportunity);
    }
    return opportunity;
  }

  async listContacts() {
    return [...this.contacts];
  }

  async listOpportunities() {
    return [...this.opportunities];
  }
}
