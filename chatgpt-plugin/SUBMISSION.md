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
4. Record a short screen video: run test cases 1 to 5 below in ChatGPT, in order. Show the estimate with its
   disclaimer, the price ranges, the emailed link, the application step, then the consent text and a booking. Paste the video URL in Review details.

## Version 1.1.0 (this upload)
Bump from 1.0.0. Upload the rebuilt ZIP as a new version of the existing plugin, re-record the video with test cases
1 to 5 below, and check these release notes:

> Three new term life tools. quote_term_life shows monthly term life price ranges from age, sex, state,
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

## Test cases
OpenAI requires exactly five that should work and three that should not. They live in `plugin.json` under `review.test_cases`, which is
the only copy; the dashboard shows them read-only after upload.

## Listing
- Display name: Crown Merchant Financial
- Short description: Life insurance prices (the dashboard allows 30 characters and three suggested prompts)
- Developer: Crown Merchant Financial LLC
- Website https://crownmerchantfinancial.com, support https://crownmerchantfinancial.com/connect,
  privacy https://crownmerchantfinancial.com/privacy, terms https://crownmerchantfinancial.com/terms
