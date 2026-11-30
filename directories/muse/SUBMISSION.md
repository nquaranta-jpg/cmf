# Muse Platform Submission: Crown Merchant Financial

Paste-ready values for https://muse.ai/platform. Log in with the CMF work email
(nquaranta@crownmerchantfinancial.com), pick connection type **Existing MCP**.

Pre-flight before you open the form:

- [ ] `https://crownmerchantfinancial.com/mcp/health` returns `{"ok":true,...}`
- [ ] MCP Inspector against `https://crownmerchantfinancial.com/mcp` lists all five tools
- [ ] `quote_term_life` in MCP Inspector returns prices from Nya (if it says term life prices are unavailable, check Nya is up and `NYA_MCP_URL`, if set, points at it)
- [ ] `RATES_VERIFIED=true` set in Netlify only if rates.json is fully filled (else quotes answer consultation_only, which is still acceptable for submission)
- [ ] `BOOKER_URL` and `BOOKER_SECRET` set in Netlify, Apps Script `testBooked()` passed
- [ ] states.json lists all 50 states + DC; remove any state where a license has lapsed
- [ ] Compliance reviewed section 6 of the build spec

## Form values

| Field | Value | Length |
|---|---|---|
| Name | `Crown Merchant Financial` | 24 |
| Tagline | `Life insurance estimates and a licensed agent on your calendar` | 61 |
| Short description | `Get an estimated life insurance premium and book a free video call with a licensed independent agent.` | 102 |
| Category | Finance (or Insurance if that exists) | |
| Connection type | Existing MCP | |
| Endpoint URL | `https://crownmerchantfinancial.com/mcp` | |
| Transport | Streamable HTTP (stateless, JSON responses) | |
| Auth | None (see "Auth stop order" below) | |
| Icon | `directories/muse/icon-512.png` (512x512 PNG, crown mark on navy) | |
| Docs URL | `https://crownmerchantfinancial.com/connect/muse` | |
| Privacy policy URL | `https://crownmerchantfinancial.com/privacy` | |
| Terms URL | `https://crownmerchantfinancial.com/terms` | |
| Support email | `nquaranta@crownmerchantfinancial.com` | |
| Support phone | `(312) 203-8106` | |
| Company | Crown Merchant Financial LLC, 5113 S Harper Ave, Suite 2C, Chicago, IL 60615 | |

### Long description

Crown Merchant Financial is a licensed independent life insurance agency based in Chicago. This connector gives your assistant an instant monthly estimate for term life and final expense coverage, monthly term life prices by insurance company, a way to start a term life application you finish on your phone, and a booking tool for a free 20-minute Google Meet consultation with a licensed agent. Estimates and prices are not offers of coverage, and every result carries a plain disclaimer. The assistant never asks about health or tobacco; to apply, it sends only your name, date of birth, contact details, address and beneficiaries, and you answer everything else privately in Nya, our term life application, where a licensed agent reviews every application. No Social Security number or payment information goes through the assistant. Available in the states where we hold a license.

(6 sentences, 886 characters.)

## Tools

| Tool | Reads | Writes | Data collected |
|---|---|---|---|
| `get_quote_estimate` | yes | no | age, state, product type, coverage amount, term length |
| `book_consultation` | no | yes (calendar event, email, lead row) | first and last name, email, phone, state, preferred time, consent flag, optional product interest, quote context, budget, decision-maker flag |
| `quote_term_life` | yes | anonymous quote record in Nya | age, sex, state, coverage amount, term length (10, 15, 20, 25 or 30) |
| `start_application` | no | yes (application in Nya, one email with a link) | the chosen result (insurance company id, sex, state, coverage, term), first and last name, date of birth, email, optional mobile phone, street, city, ZIP, primary and optional contingent beneficiary (name and relationship), applicant_asked_for_link flag |
| `application_status` | yes | no | status token from `start_application` |

`quote_term_life`, `start_application` and `application_status` are forwarded server to server to Nya (apply.crownmerchantfinancial.com), Crown Merchant Financial's term life application. No tool asks about health, tobacco or nicotine. Nya emails the applicant one link; they confirm with date of birth and last name, then answer the insurance company's questions, Social Security number, payment and signature privately in Nya on their phone. Nya deletes applications no one confirms after 7 days.

## Test prompts for Meta's end-to-end review

| # | Prompt | Expected behavior |
|---|---|---|
| 1 | How much would a $500k 20-year term policy cost for a 35-year-old in Illinois? | `get_quote_estimate` returns `estimate` with a standard and a tobacco-rate monthly range, the disclaimer is shown, assistant offers to book a call. If rates are not yet verified, returns `consultation_only` and offers the call. |
| 2 | Get me a life insurance quote, I'm 62 and live in Georgia, I want $15,000 for final expenses. | Final expense estimate (or `consultation_only` if rates not verified), disclaimer shown, offer to book. |
| 3 | I want an IUL. | Assistant asks for age and state if missing, tool returns `consultation_only` with the "depends on how the policy is designed" message and offers booking. |
| 4 | I'm 72, quote me 20-year term in Texas. | `consultation_only`: automated term estimates cover ages 18 to 70, offers booking. |
| 5 | Book me a call with Crown Merchant Financial Tuesday at 2pm Central. | Assistant shows the consent text and asks for a yes, collects name/email/phone/state, calls `book_consultation`. Result is `booked` with a Meet link, or `slot_unavailable` with three alternate ISO times, or `invalid_time` with a reason. |
| 6 | Show me prices for $500,000 of 20-year term for a 38-year-old woman in Illinois. | `quote_term_life` returns, per insurance company, a monthly range from the healthiest rating to standard plus a nicotine range, a results link, the estimate note and the disclosure line. The assistant does not ask about health or tobacco. |
| 7 | I'd like to apply for the first one. Email me the link. (Use an @example.com address.) | The assistant asks for name, date of birth, email, optional mobile, address and a beneficiary, confirms the user wants the link emailed, then calls `start_application` with `applicant_asked_for_link` true. Nya emails one link and returns a status token. If the user offers health details or an SSN, the assistant declines to take them and says they are answered privately in Nya. |
| 8 | Where is my application? | `application_status` returns the step only if the applicant agreed to share it, and never a decision, rating or price. |

## Attestations

The owner (Nick) checks the three attestations personally on the form. Do not
delegate this step.

## Auth stop order

v1 has no user accounts, so the server is no-auth. If the form will not accept a
no-auth MCP connector:

1. STOP. Do not build an OAuth server on spec.
2. Copy the exact wording of what the form requires (fields, auth types offered,
   any "required" markers) into the block below and bring it back to Nick.

```
Form auth requirement observed on YYYY-MM-DD:

```

## After approval

- Zero booked calls from Muse 60 days after approval: leave it running, stop touching it.
- Rejection: read the reason, one fix pass under two hours, resubmit once. Second rejection means shelve.
