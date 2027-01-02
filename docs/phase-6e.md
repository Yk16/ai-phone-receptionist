# Phase 6E · Call management

Open [Calls](http://localhost:3000/calls) to see the signed-in business's
LiveKit browser, WebSocket and [SIP](phase-6d.md) calls. The **Live now**
count includes all live calls for the business. Search and channel filters
narrow the displayed list. **All calls** also includes previous conversations.

## Upgrade from Phase 6D

Finish ongoing calls. Stop the API and both workers before upgrading.
From PowerShell, with Docker Desktop running, apply the migration once.

```powershell
Set-Location C:\project\ai-phone-receptionist
docker compose up -d --wait
npm --prefix server run db:migrate:deploy
npm --prefix server run db:generate
npm --prefix server run sip:up
```

For browser-only LiveKit setups, use `livekit:up` in place of `sip:up`.
WebSocket alone needs neither command. Follow the [browser setup](phase-6c.md)
and [phone setup](phase-6d.md) for first-time model installation and routing.
Start the processes you use in separate PowerShell terminals at the project
root. Leave Ollama running.

| Process | Command |
| --- | --- |
| API and WebSocket calls | `npm run dev:server` |
| Dashboard | `npm run dev` |
| LiveKit browser worker | `npm --prefix server run livekit:agent` |
| Local SIP worker | `npm --prefix server run sip:agent` |

## Check the workflow

1. Start a [browser call](http://localhost:3000/receptionist) in one tab.
   In a second tab, open **Calls → Live now** under the same business.
   The list refreshes about every 7.5 seconds while visible. **Refresh**
   checks immediately. A short call may finish between refreshes. Look in
   **All calls** for its record.
2. Open a live row. Ask a question in the caller tab. Check the duration and
   transcript in the staff tab. Saved turns refresh about every five seconds.
   Scroll up to pause automatic scrolling and return to the bottom to resume.
   The staff view reads the transcript without joining the audio room.
3. Select **Request handoff**, enter a reason and choose **Create handoff**.
   Check [Handoffs](http://localhost:3000/handoffs) for the pending request.
   Staff can follow up while the AI continues the call. This creates a work
   item and does not transfer the audio to a person.
4. Select **End call → Cancel** and check that the caller can still speak.
   Then select **End call → Confirm end**. The worker checks for requests
   every two seconds, closes the connection and records the end reason.
   A completed booking remains in **Appointments** after hang-up.
5. Review the completed row in **All calls**. Search by linked customer name,
   phone number or exact SIP extension. An anonymous call can remain labeled
   **Unknown caller** until the conversation links a customer.

## Call state and recovery

- The API and voice workers share PostgreSQL. Only voice sessions write a
  check-in timestamp. Caller-supplied metadata cannot make a record live.
- A missing signal for 60 seconds removes a call from **Live now**.
  The API checks for expired sessions at startup and every 30 seconds.
  It records **Abandoned** and uses the last check-in to estimate duration.
- Pre-upgrade and manually imported in-progress records without a check-in
  appear as **Unverified**. The migration preserves their stored status.
  These rows have no remote hang-up action.
- Creating a handoff keeps a live session open. On hang-up, confirmed bookings
  from the session take priority in its summary. The call detail also shows
  its end reason and transcript.

## API and verification

Both dashboard roles can manage their own business's calls. The API checks
the signed-in account on each request.

| Request | Result |
| --- | --- |
| `GET /api/calls?live=true&channel=PHONE&search=1001` | Matching calls and the business-wide count in `meta.liveCount` |
| `GET /api/calls/:id` | Call state, transcript, customer and linked handoffs |
| `POST /api/calls/:id/end` | HTTP 202 while the request is pending, 409 for an inactive call and 404 for an unknown or other business's call |
| `POST /api/handoffs` | Creates a follow-up request for the specified call |

The end request records the staff user and time. Repeating a pending request
keeps the original values. The worker records completion. A generic PATCH
cannot bypass the managed call lifecycle.

```powershell
npm --prefix server test
npm --prefix server run test:integration
npm run test:voice
python -B server/tests/test_stt.py
npm run lint
npm run build
```

The separate Chrome checks used two tabs and temporary businesses. They
covered live transcripts, handoffs, cancelled and confirmed hang-ups, mobile
layout, history and browser audio cleanup. A loopback SIP caller also
received a BYE after the staff end request. These checks used simulated
input and local services.
