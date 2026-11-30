# Reviewing identity verifications (CNIC)

PitchBridge has two account types, Entrepreneur and Investor/Participant. There is **no admin account and no admin page** in the app, and nothing in the app can mark anyone as verified.
Instead, a person the platform operator authorises (for example the project owner) reviews submissions in the **Supabase dashboard** of this project.
Only members of the Supabase project can open it. No automated CNIC check (such as NADRA Verisys) is integrated, so every decision is a manual review and is recorded as `manual_review`.

The database side is in `supabase/migrations/20261201090000_identity_verification.sql` and `supabase/migrations/20261203090000_entrepreneur_profile_gate.sql` (the profile & identity form that must be complete before publishing).

## What the entrepreneur submits

Identity is section 4 of the entrepreneur profile form (`/app/profile`). Sections 1 to 3 (photo, introduction, skills, education, work experience, links) are public on their microsite; section 4 is not.

- Full legal name and CNIC number (13 digits). The legal name is the **name on their profile**: the database refuses a submission whose legal name differs from the profile name, so the name you check against the card is the name the public sees.
- Three photos in the private bucket `identity-documents`, inside `<user id>/<random folder>/`: `front`, `back` and `selfie` (the person holding their CNIC). JPG, PNG or WebP, up to 5 MB each.
- Their consent to the review, with its exact wording and time.

The submission starts as **Pending verification**. Once the rest of their profile is complete, the entrepreneur can publish pitches while it is pending, but the Verified badge appears only after you approve it. Uploading a CNIC never makes anyone verified by itself.

While a submission is pending or verified, the entrepreneur **cannot change their profile name** (the database refuses it), because it must keep matching the CNIC.

## 1. See what is waiting

In the dashboard, open **SQL Editor** and run:

```sql
select * from identity_review.queue;
```

Each row shows the submission id, the account's email, its **public name** (the name on the profile, which the badge will stand next to), the **legal name** and the **CNIC number** as typed, and the three photo paths. It also shows warning counts:

- `same_cnic_verified_on_other_accounts`: this CNIC already verifies another account. Reject.
- `same_cnic_submitted_by_other_accounts`: someone else has submitted this CNIC before. Look closer.
- `earlier_rejections`: how often this account was rejected before.

## 2. Look at the photos

Open **Storage > identity-documents** and the folder named after the user id, then the submission's folder. Check that:

1. The front photo is a real CNIC, not a screenshot, printout or edited image, with all four corners visible.
2. The **name and CNIC number on the card match** the legal name and number in the queue.
3. The card has not expired.
4. The selfie shows a person holding **the same card**, and their face matches the photo on the card.
5. The **public name** (the same as the legal name, see above) is the full name printed on the card. The badge will stand next to it.

## 3. Record the decision

Approve:

```sql
select identity_review.decide('<submission id>', 'verified', null, '<your name or initials>');
```

Reject (the reason is shown to the entrepreneur, so do not include the CNIC number or other personal data):

```sql
select identity_review.decide('<submission id>', 'rejected', 'The back of the CNIC is blurry. Please take a clearer photo.', '<your name or initials>');
```

Either way the full CNIC number is erased from the database (the last four digits stay), and the entrepreneur gets a notification. After a rejection they can submit again (at most three times in 24 hours).

To **withdraw a badge** later (for example after a report), reject the verified submission with a reason:

```sql
select identity_review.decide('<submission id>', 'rejected', 'Your badge was withdrawn because ...', '<your name or initials>');
```

Their published pitches stay public; they cannot publish new ones until they submit again.

To let an entrepreneur **correct their name** (a typo, or a legal name change), reject their pending or verified submission with a reason such as "Reopened so you can correct your name. Please submit again." The name unlocks, they fix it on their profile and submit again, and you review the new submission.

`decide()` refuses to run for an app user's token, so it can only be used from the dashboard (or the Supabase CLI as the project owner).

## 4. Delete the photos

Photos are only needed for the review. After deciding, run:

```sql
select * from identity_review.photos_to_delete;
```

and delete those files in **Storage > identity-documents** (select the submission's folder and delete it). The list also contains uploads older than a day that never became a submission. SQL cannot delete stored files, so this step is done in the Storage browser.

## Who can see what

| Data | Entrepreneur (owner) | Other users and visitors | Reviewer (dashboard) |
| --- | --- | --- | --- |
| Status, legal name, last 4 CNIC digits, rejection reason | Yes | No | Yes |
| Full CNIC number | No | No | Yes, until the decision |
| CNIC photos | Only during the first hour of their own upload | No | Yes, until deleted |
| Verified or not (the badge) | Yes | Yes | Yes |

## Integrating an automated service later

If a real verification service (for example NADRA Verisys through an authorised provider) is contracted, it should run in a Supabase Edge Function with the service role, call the provider, and record the result in `identity_verifications` with a new `review_method` value (the check constraint must be extended). Until then the app must not claim automated verification.
