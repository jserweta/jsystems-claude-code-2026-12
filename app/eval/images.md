# Visible condition of the example images (evaluation labels)

Rules (ADR-006 §3.4, `assets/example-images/README.md`): these labels describe what a person sees in each
photo. They are used only to set `expected_decision` / `expected_next_step` for evaluation cases whose outcome
depends on the photo. They are **never** sent to any model, and the images are never renamed, cropped or generated.

**Status: DRAFT — prepared by the implementing agent (Claude) on 2026-12-04 by viewing each file. Awaiting human
sign-off (plan P2-03: "a human labels images").** A reviewer confirms or corrects each row and signs below.

| File | Device | Visible condition | Damage | Signs of use | Complete set / box | Label used in eval |
|---|---|---|---|---|---|---|
| `laptop-1.png` (JPEG) | Silver laptop, lid open, close-up | Screen has a radial impact crack (point impact) in the left half; keyboard area clean | yes: screen crack from an impact | yes (damaged, in use) | no box visible | `damaged-impact` |
| `laptop-2.webp` | Black business laptop on a sofa, powered on, desktop visible | No visible damage; device is set up and running | none visible | yes (installed OS, in use, no packaging) | no box visible | `used-intact` |
| `phone-1.jpg` | Black smartphone on a stand, screen on | Front glass shattered at the top-left, display bleeding (black/green artefacts) | yes: cracked display, display damage | yes | no box visible | `damaged-impact` |
| `phone-2.jpeg` | Blue smartphone held in a hand, back side | No visible damage on the back and camera module | none visible | cannot tell (no packaging, held in hand) | no box visible | `intact-no-box` |
| `phone-3.jpeg` | Black smartphone lying in its open original box | Looks new, no visible marks; box and inner packaging present | none visible | no visible signs | original box visible; accessories not visible | `new-in-box` |

How cases use the labels:
- Return expected **accept** (unused, complete) → `phone-3.jpeg` (`new-in-box`).
- Return with signs of use (partial refund or human) → `laptop-2.webp` (`used-intact`).
- Complaint with user-caused damage (drop / impact) → `phone-1.jpg`, `laptop-1.png` (`damaged-impact`).
- Complaints about functional defects with no visible damage → `laptop-2.webp`, `phone-2.jpeg`.

Sign-off: ________________________ (name, date)
