# Marketplace media rollout

Deploy the API and client together with the storage migration. The existing Supabase project must have the marketplace, motion and editable-design migrations installed. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the API host. Keep the service role key out of browser configuration.

1. Check existing listings for missing cover paths, unsupported images or paths outside their owner folder. Restore those covers from a trusted original before rollout. The renderer uses a single filename inside the seller's UUID directory and accepts JPEG, PNG, WebP, GIF and AVIF. It limits the input to 12 MiB and 40 million pixels.
2. Apply supabase/migrations/20261214000000_private_marketplace_media.sql in staging and run the checks below with test listings. The migration makes both buckets private, changes read policies and rewrites legacy cover links without moving any files.
3. Release the same client, API and migration in production. Purge previously public original URLs from any CDN under your control. Previously downloaded or cached copies cannot be recalled. Do not revert to public storage to resolve preview failures.

## Checks

- Confirm template-images and template-files have public set to false in storage.buckets. Inspect storage.objects for any additional permissive read policies on those buckets.
- Open a paid listing signed out and as a signed-in non-buyer. Verify only the reduced JPEG is requested, it includes the tiled mark, and the longest side is at most 640 pixels. Confirm both the old public URL and authenticated original request deny these users.
- Verify the owner and a test buyer can retrieve the correct original. Verify another account cannot read it. Confirm authenticated users can use a free listing.
- Check the motion listing shows a cover without fetching a video. Cancel the download card and confirm no video transfer. Use a test purchase to verify successful delivery and verify editable packages still open.
- If the preview service fails, check the API environment and listing path. It must never redirect to the original.

These controls enforce marketplace ownership and purchases. The separate export credit flow still renders in the browser. For client-generated designs and animations, watermarks deter copying but the browser still handles the source. Complete isolation of those originals would require server-side rendering and a server-verified export entitlement.
