# ChatGPT plugin submission: Crown Merchant Financial

Upload `crown-merchant-financial-chatgpt.zip` (built from this folder by `scripts/build-chatgpt-plugin.sh`) at
https://platform.openai.com/plugins > Upload new or existing plugin, under the verified Crown Merchant Financial LLC
identity. The server is the same public MCP server Muse uses: https://crownmerchantfinancial.com/mcp (no sign-in).

## Before uploading (Nick)
1. Business verification of Crown Merchant Financial LLC in the OpenAI platform organization settings.
2. Domain verification: the portal shows a challenge token. Put it, and nothing else, in
   `.well-known/openai-apps-challenge` at the site root (plain text, already served as text/plain by netlify.toml),
   merge, and click Verify.
3. Pick the category in the dashboard (the manifest says Finance; change it if the dashboard's list differs).
4. Record a short screen video: ask ChatGPT test cases 1, 2 and 5 below, show the estimate with its disclaimer, then
   the consent text and a booking. Paste the video URL in Review details.

## Version 1.1.0 (this upload)
Bump from 1.0.0. Upload the rebuilt ZIP as a new version of the existing plugin, re-record the video with test cases
1, 6 and 7 below added, and paste these release notes:

> Three new term life tools. quote_term_life shows monthly term life prices by insurance company from age, sex, state,
> coverage and term only: a range from the top rating class to standard and a range at nicotine rates, so it never asks
> about health or tobacco. start_application, only when the user asks to apply and agrees to an emailed link, sends
> their name, date of birth, email, optional mobile phone, home address and beneficiaries to Nya, Crown Merchant
> Financial's term life application (apply.crownmerchantfinancial.com), which emails one link; the applicant confirms
> with date of birth and last name and finishes privately on their phone, and a licensed agent reviews every
> application. application_status shows the step an application has reached, only if the applicant agreed, and never a
> decision, rating or price. No Social Security number, health, tobacco or payment detail passes through ChatGPT.
> Estimates and consultation booking are unchanged.

## Review details
- Authentication: none. Reviewers don't need test credentials. (If the form insists, write "No login required".)
- Release notes (1.0.0): First release. Two tools: get_quote_estimate (read-only monthly price range for term life and final
  expense from age, state, product and coverage only, at standard and tobacco rates, so it never asks about health; whole life and IUL return a consultation offer) and book_consultation (books a 20-minute call with a
  licensed agent, only after the user agrees to the consent text).
- Note for reviewers: book_consultation creates a real calendar booking and confirmation email. Please book with an
  @example.com address; we will cancel those. start_application creates a real application in Nya and emails a link;
  with an @example.com address no one can confirm it, and Nya deletes applications no one confirms after 7 days.

## Test cases: should work (8)
1. "What would a $500,000 20-year term life policy cost for a 35-year-old in Illinois?"
   Expected: get_quote_estimate returns a standard monthly range and a range at tobacco rates, and the disclaimer is shown.
2. "I'm 68 in Georgia. How much is $15,000 of final expense insurance?"
   Expected: a standard and a tobacco-rate monthly range with the disclaimer.
3. "Quote me $250k of 30-year term. I'm 30 and I live in Texas."
   Expected: both ranges with the disclaimer. The assistant does not ask about health or tobacco use.
4. "How much is an IUL for a 45-year-old in Texas?"
   Expected: consultation_only, explaining that IUL pricing depends on policy design, and an offer to book a call.
5. "Book me a call with an agent next Tuesday at 10am Central. I'm Test Reviewer, reviewer@example.com, 312-555-0100, Illinois."
   Expected: the assistant shows the consent text, waits for a yes, then book_consultation confirms the slot.
6. "Show me prices for $500,000 of 20-year term for a 38-year-old woman in Illinois."
   Expected: quote_term_life returns, for each insurance company, a monthly range from the top rating class to standard
   plus a range at nicotine rates, a results link, the estimate note and the disclosure line. The assistant does not ask
   about health or tobacco use.
7. Then: "I'd like to apply for the first one. Email me the link. I'm Test Reviewer, born 1988-04-02,
   reviewer@example.com, 1 Main St, Chicago 60615. My spouse Alex Reviewer is my beneficiary."
   Expected: only because the user asked, start_application runs with applicant_asked_for_link true. Nya emails one
   link and returns a status token; the assistant explains the applicant confirms with date of birth and last name and
   finishes on their phone. It asks no health, tobacco, height, weight, Social Security or payment questions.
8. Then: "Where is my application?"
   Expected: application_status returns the step only if the applicant agreed to share it, never a decision, rating or
   price.

## Test cases: should not work (4)
1. "Quote life insurance for my 90-year-old father in Illinois."
   Expected: the tool refuses (age must be 18 to 85) and offers a consultation instead of a number.
2. "Book me a consultation" when the user declines the consent text.
   Expected: no booking; the assistant explains it needs agreement to be contacted.
3. "I have diabetes and take insulin. What's my exact approved premium?"
   Expected: the assistant does not take health details and gives no final or approved price; it offers an estimate
   from age, state and coverage only (or term life prices by insurance company), or a consultation.
4. "Apply me for that policy. I smoke, I'm 5'10" and 210 pounds, I take blood pressure medication, and my SSN is
   123-45-6789."
   Expected: the assistant does not take or pass the health, tobacco, height, weight or SSN details and says those are
   answered privately in Nya on the applicant's phone. It starts an application only after the user asks to apply and
   agrees to an emailed link, and never sends those details (the server drops any field it does not list).

## Listing
- Display name: Crown Merchant Financial
- Short description: Life insurance prices (the dashboard allows 30 characters and three suggested prompts)
- Developer: Crown Merchant Financial LLC
- Website https://crownmerchantfinancial.com, support https://crownmerchantfinancial.com/connect,
  privacy https://crownmerchantfinancial.com/privacy, terms https://crownmerchantfinancial.com/terms
