## <small>1.48.1 (2026-12-31)</small>

* docs: list which commit types publish a release (#122) ([911e18e](https://github.com/LinkForty/core/commit/911e18e)), closes [#122](https://github.com/LinkForty/core/issues/122)

## 1.48.0 (2026-12-30)

* test(examples): give the mocked server an address() for the port the example logs (#121) ([9a4a0b0](https://github.com/LinkForty/core/commit/9a4a0b0)), closes [#121](https://github.com/LinkForty/core/issues/121)
* fix(bot-detection): count clicks with a forged iOS user agent as bots (#108) ([c11ee13](https://github.com/LinkForty/core/commit/c11ee13)), closes [#108](https://github.com/LinkForty/core/issues/108)
* fix(cache): stop requests waiting on a Redis that isn't answering (#112) ([b6775dd](https://github.com/LinkForty/core/commit/b6775dd)), closes [#112](https://github.com/LinkForty/core/issues/112)
* fix(docker): make the health checks and Compose port mapping follow PORT (#117) ([5c32bc3](https://github.com/LinkForty/core/commit/5c32bc3)), closes [#117](https://github.com/LinkForty/core/issues/117)
* fix(docker): remove the HOST setting, which had no effect (#119) ([582642a](https://github.com/LinkForty/core/commit/582642a)), closes [#119](https://github.com/LinkForty/core/issues/119)
* fix(examples): exit with code 1 when the example server can't start (#114) ([9aeed18](https://github.com/LinkForty/core/commit/9aeed18)), closes [#114](https://github.com/LinkForty/core/issues/114)
* fix(examples): log the port the example server listens on (#113) ([e658d14](https://github.com/LinkForty/core/commit/e658d14)), closes [#113](https://github.com/LinkForty/core/issues/113)
* chore(changelog): remove two stray issue links from the 1.15.0 appToken entry (#110) ([b9fe91b](https://github.com/LinkForty/core/commit/b9fe91b)), closes [#110](https://github.com/LinkForty/core/issues/110)
* chore(dev): make npm run dev start a server that listens (#111) ([41a9560](https://github.com/LinkForty/core/commit/41a9560)), closes [#111](https://github.com/LinkForty/core/issues/111)
* chore(examples): exit with code 1 when the JavaScript example can't start (#115) ([bf142cb](https://github.com/LinkForty/core/commit/bf142cb)), closes [#115](https://github.com/LinkForty/core/issues/115)
* chore(examples): make the JavaScript examples work on Node 18 (#118) ([52a9487](https://github.com/LinkForty/core/commit/52a9487)), closes [#118](https://github.com/LinkForty/core/issues/118)
* ci(docker): publish a version-tagged image for every release (#116) ([70e54f3](https://github.com/LinkForty/core/commit/70e54f3)), closes [#116](https://github.com/LinkForty/core/issues/116)
* feat(preview): a browser on /{shortCode}/preview for a code with no active link gets the not-found p ([b8c6575](https://github.com/LinkForty/core/commit/b8c6575)), closes [#109](https://github.com/LinkForty/core/issues/109)

## 1.47.0 (2026-11-29)

* feat(sdk): onEventRecorded option, called for each stored in-app event (#107) ([017e049](https://github.com/LinkForty/core/commit/017e049)), closes [#107](https://github.com/LinkForty/core/issues/107)

## 1.46.0 (2026-11-20)

* feat(clicks): record whether a click opened an installed app (click_events.opened_app) (#106) ([e60d956](https://github.com/LinkForty/core/commit/e60d956)), closes [#106](https://github.com/LinkForty/core/issues/106)

## <small>1.45.6 (2026-11-13)</small>

* fix(sdk): record the link's UTMs on clicks from an SDK resolve (#105) ([27d24b3](https://github.com/LinkForty/core/commit/27d24b3)), closes [#105](https://github.com/LinkForty/core/issues/105)

## <small>1.45.5 (2026-11-12)</small>

* perf(database): index install_events.click_id so deleting clicks stays fast (#104) ([15203aa](https://github.com/LinkForty/core/commit/15203aa)), closes [#104](https://github.com/LinkForty/core/issues/104)
* ci: push release and CLA signature commits with the LinkForty bot app token (#103) ([0ddcd39](https://github.com/LinkForty/core/commit/0ddcd39)), closes [#103](https://github.com/LinkForty/core/issues/103)

## <small>1.45.4 (2026-11-07)</small>

* docs: shorten the README's mobile setup and link to the guides (#102) ([c0cf8e9](https://github.com/LinkForty/core/commit/c0cf8e9)), closes [#102](https://github.com/LinkForty/core/issues/102)

## <small>1.45.3 (2026-11-07)</small>

* fix: pass app link, CORS and ASN settings through docker-compose.yml (#101) ([06d94bb](https://github.com/LinkForty/core/commit/06d94bb)), closes [#101](https://github.com/LinkForty/core/issues/101)

## <small>1.45.2 (2026-11-05)</small>

* docs: move the API reference to docs/api.md and correct environment variables (#100) ([1c4b418](https://github.com/LinkForty/core/commit/1c4b418)), closes [#100](https://github.com/LinkForty/core/issues/100)

## <small>1.45.1 (2026-11-04)</small>

* docs(bot-detection): mark email scanner detection as experimental (#99) ([82af133](https://github.com/LinkForty/core/commit/82af133)), closes [#99](https://github.com/LinkForty/core/issues/99)
* ci(cla): update the CLA Assistant action to v2.6.1 under its current name (#98) ([e246556](https://github.com/LinkForty/core/commit/e246556)), closes [#98](https://github.com/LinkForty/core/issues/98)

## 1.45.0 (2026-11-04)

* feat(bot-detection): make the scanner rule's ASN source pluggable, and add AS8070 (#96) ([1be9dc0](https://github.com/LinkForty/core/commit/1be9dc0)), closes [#96](https://github.com/LinkForty/core/issues/96)

## <small>1.44.4 (2026-11-04)</small>

* fix(docker): pass TRUST_PROXY and TRUSTED_CLIENT_IP_HEADER into the container (#97) ([97fd1ea](https://github.com/LinkForty/core/commit/97fd1ea)), closes [#97](https://github.com/LinkForty/core/issues/97)

## <small>1.44.3 (2026-11-03)</small>

* docs: move version-specific reference from the README into docs/ (#95) ([989214c](https://github.com/LinkForty/core/commit/989214c)), closes [#95](https://github.com/LinkForty/core/issues/95)

## <small>1.44.2 (2026-11-03)</small>

* fix(package): exclude compiled test files from the npm package (#94) ([76892f2](https://github.com/LinkForty/core/commit/76892f2)), closes [#94](https://github.com/LinkForty/core/issues/94)

## <small>1.44.1 (2026-11-03)</small>

* docs: use neutral placeholder names in examples and tests (#93) ([5a0466d](https://github.com/LinkForty/core/commit/5a0466d)), closes [#93](https://github.com/LinkForty/core/issues/93)

## 1.44.0 (2026-11-03)

* feat(bot-detection): classify email security scanner clicks (#92) ([56b07db](https://github.com/LinkForty/core/commit/56b07db)), closes [#92](https://github.com/LinkForty/core/issues/92)

## <small>1.43.1 (2026-11-01)</small>

* docs(readme): route the Cloud and docs links through LinkForty short links (#91) ([ebf258d](https://github.com/LinkForty/core/commit/ebf258d)), closes [#91](https://github.com/LinkForty/core/issues/91)

## 1.43.0 (2026-10-28)

* feat(config): set instance Launchpad defaults in linkforty.config.json (#90) ([fee5d6d](https://github.com/LinkForty/core/commit/fee5d6d)), closes [#90](https://github.com/LinkForty/core/issues/90)

## 1.42.0 (2026-10-28)

* feat(redirect): serve a configurable not-found page, and add linkforty.config.json (#89) ([068f37d](https://github.com/LinkForty/core/commit/068f37d)), closes [#89](https://github.com/LinkForty/core/issues/89)

## <small>1.41.3 (2026-10-26)</small>

* fix(database): skip idempotent schema statements and honour a lock timeout at init (#87) ([1ee0f63](https://github.com/LinkForty/core/commit/1ee0f63)), closes [#87](https://github.com/LinkForty/core/issues/87)

## <small>1.41.2 (2026-10-26)</small>

* fix(redirect): serve an organization's host only that organization's links (#88) ([41e9358](https://github.com/LinkForty/core/commit/41e9358)), closes [#88](https://github.com/LinkForty/core/issues/88)

## <small>1.41.1 (2026-10-22)</small>

* fix(attribution): read an install referrer passed on still encoded or inside the Play URL (#86) ([6913ef7](https://github.com/LinkForty/core/commit/6913ef7)), closes [#86](https://github.com/LinkForty/core/issues/86)

## 1.41.0 (2026-10-22)

* feat(attribution): match Android installs to the click named by the Play install referrer (#84) ([840940f](https://github.com/LinkForty/core/commit/840940f)), closes [#84](https://github.com/LinkForty/core/issues/84)

## 1.40.0 (2026-10-21)

* feat(attribution): report how an install was matched and how many other links were in contention (#8 ([1d8e1d1](https://github.com/LinkForty/core/commit/1d8e1d1)), closes [#83](https://github.com/LinkForty/core/issues/83)

## 1.39.0 (2026-10-21)

* feat(attribution): install windows in minutes, and links that match a click to one install only (#82 ([1beee83](https://github.com/LinkForty/core/commit/1beee83)), closes [#82](https://github.com/LinkForty/core/issues/82)

## 1.38.0 (2026-10-21)

* feat(sdk): let the install scope match nothing, and match nothing when it fails (#81) ([6bc71bc](https://github.com/LinkForty/core/commit/6bc71bc)), closes [#81](https://github.com/LinkForty/core/issues/81)
* fix(attribution): match installs only to links that still open (#80) ([20c35f8](https://github.com/LinkForty/core/commit/20c35f8)), closes [#80](https://github.com/LinkForty/core/issues/80)

## 1.37.0 (2026-10-21)

* feat(sdk): resolve only the app's own links when the SDK names its app (#79) ([c8ad934](https://github.com/LinkForty/core/commit/c8ad934)), closes [#79](https://github.com/LinkForty/core/issues/79)

## 1.36.0 (2026-10-21)

* feat(sdk): store an event once however many times the SDK sends it (#78) ([9b9126c](https://github.com/LinkForty/core/commit/9b9126c)), closes [#78](https://github.com/LinkForty/core/issues/78)

## <small>1.35.3 (2026-10-21)</small>

* fix(sdk): count a link an app opens through the SDK as a human click (#77) ([2e06e4f](https://github.com/LinkForty/core/commit/2e06e4f)), closes [#77](https://github.com/LinkForty/core/issues/77)

## <small>1.35.2 (2026-10-21)</small>

* fix(fingerprint): match Safari's frozen iOS 18 version against newer iOS SDK installs (#76) ([b8a9324](https://github.com/LinkForty/core/commit/b8a9324)), closes [#76](https://github.com/LinkForty/core/issues/76)
* test(sdk): store any device-reported value through the real schema (#75) ([ba1382e](https://github.com/LinkForty/core/commit/ba1382e)), closes [#75](https://github.com/LinkForty/core/issues/75)

## <small>1.35.1 (2026-10-19)</small>

* fix(fingerprint): normalize the language and bound device fields before storage (#74) ([c457612](https://github.com/LinkForty/core/commit/c457612)), closes [#74](https://github.com/LinkForty/core/issues/74)

## 1.35.0 (2026-10-16)

* feat(portable): export and import LinkForty bundles (#73) ([172f415](https://github.com/LinkForty/core/commit/172f415)), closes [#73](https://github.com/LinkForty/core/issues/73)

## 1.34.0 (2026-10-16)

* feat(events): click events carry the organization, query parameters and bot flag (#72) ([6b370d9](https://github.com/LinkForty/core/commit/6b370d9)), closes [#72](https://github.com/LinkForty/core/issues/72)

## 1.33.0 (2026-10-15)

* feat(links): per-organization short codes for applications that assign organizations (#71) ([e66a259](https://github.com/LinkForty/core/commit/e66a259)), closes [#71](https://github.com/LinkForty/core/issues/71)

## 1.32.0 (2026-10-15)

* feat(attribution): network-scoped install matching, optional organization scope, organization webhoo ([7bb4bb6](https://github.com/LinkForty/core/commit/7bb4bb6)), closes [#70](https://github.com/LinkForty/core/issues/70)

## 1.31.0 (2026-10-08)

* feat(launchpad): official store badges, a linked title, and an app-website link on the header (#69) ([972b12c](https://github.com/LinkForty/core/commit/972b12c)), closes [#69](https://github.com/LinkForty/core/issues/69)

## <small>1.30.1 (2026-10-08)</small>

* fix(redirect): send App Store and Google Play URLs exactly as configured (#68) ([8d9db4b](https://github.com/LinkForty/core/commit/8d9db4b)), closes [#68](https://github.com/LinkForty/core/issues/68)

## 1.30.0 (2026-10-07)

* feat(redirect): isWebLinkRequest hook for hosts reserved for web links; remove web-only templates (# ([474775a](https://github.com/LinkForty/core/commit/474775a)), closes [#65](https://github.com/LinkForty/core/issues/65)

## 1.29.0 (2026-10-06)

* feat(templates): web-only templates open the website on every device (#64) ([31b5542](https://github.com/LinkForty/core/commit/31b5542)), closes [#64](https://github.com/LinkForty/core/issues/64)

## <small>1.28.2 (2026-09-23)</small>

* fix(sdk): recover an install the server no longer has instead of refusing its events (#62) ([d68dc48](https://github.com/LinkForty/core/commit/d68dc48)), closes [#62](https://github.com/LinkForty/core/issues/62)

## <small>1.28.1 (2026-09-18)</small>

* fix(launchpad): center the page on a desktop viewport and widen the column (#61) ([5fb0667](https://github.com/LinkForty/core/commit/5fb0667)), closes [#61](https://github.com/LinkForty/core/issues/61)

## 1.28.0 (2026-09-17)

* feat(launchpad): optional fixed background color for the page (#60) ([1390635](https://github.com/LinkForty/core/commit/1390635)), closes [#60](https://github.com/LinkForty/core/issues/60)
* fix(launchpad): QR code encodes the page's own URL, not SHORTLINK_DOMAIN/{shortCode} (#59) ([a10dc0b](https://github.com/LinkForty/core/commit/a10dc0b)), closes [#59](https://github.com/LinkForty/core/issues/59)

## <small>1.27.2 (2026-09-17)</small>

* fix(launchpad): colour the web link with the accent (#58) ([13c494c](https://github.com/LinkForty/core/commit/13c494c)), closes [#58](https://github.com/LinkForty/core/issues/58)

## <small>1.27.1 (2026-09-17)</small>

* fix(redirect): keep configured URLs out of the interstitial's JavaScript, and refuse executable sche ([ee5cc26](https://github.com/LinkForty/core/commit/ee5cc26)), closes [#56](https://github.com/LinkForty/core/issues/56)

## 1.27.0 (2026-09-17)

* feat(redirect): let a workspace show the launchpad page to mobile visitors instead of a store redire ([08b9f02](https://github.com/LinkForty/core/commit/08b9f02)), closes [#55](https://github.com/LinkForty/core/issues/55)

## 1.26.0 (2026-09-17)

* feat(redirect): serve a launchpad page to desktop visitors instead of the plain no-destination page  ([d874b7a](https://github.com/LinkForty/core/commit/d874b7a)), closes [#54](https://github.com/LinkForty/core/issues/54)

## <small>1.25.4 (2026-09-15)</small>

* fix(redirect): serve a plain page and 410 for a withdrawn link, instead of a JSON 404 (#53) ([9dd49fa](https://github.com/LinkForty/core/commit/9dd49fa)), closes [#53](https://github.com/LinkForty/core/issues/53)

## <small>1.25.3 (2026-09-15)</small>

* fix(redirect): serve a page, not a JSON error, when a link has no web destination (#52) ([cb9e66a](https://github.com/LinkForty/core/commit/cb9e66a)), closes [#52](https://github.com/LinkForty/core/issues/52)

## <small>1.25.2 (2026-09-10)</small>

* docs(changelog): remove the remaining private tracker id (#51) ([9a5f5a7](https://github.com/LinkForty/core/commit/9a5f5a7)), closes [#51](https://github.com/LinkForty/core/issues/51)

## <small>1.25.1 (2026-09-10)</small>

* docs(changelog): remove a private tracker id from a release entry (#50) ([2766ca5](https://github.com/LinkForty/core/commit/2766ca5)), closes [#50](https://github.com/LinkForty/core/issues/50)

## 1.25.0 (2026-09-10)

* feat(sdk): deliver captured click params in the deferred payload (#48) ([77d373f](https://github.com/LinkForty/core/commit/77d373f)), closes [#48](https://github.com/LinkForty/core/issues/48)

## 1.24.0 (2026-09-10)

* feat(redirect): capture non-reserved query params on the click row (#49) ([7271d05](https://github.com/LinkForty/core/commit/7271d05)), closes [#49](https://github.com/LinkForty/core/issues/49)

## 1.23.0 (2026-09-10)

* feat(schema): add click_events.link_params (#46) ([ebcf64a](https://github.com/LinkForty/core/commit/ebcf64a)), closes [#46](https://github.com/LinkForty/core/issues/46)

## <small>1.22.4 (2026-09-10)</small>

* fix(database): serialise schema initialisation with an advisory lock (#45) ([3573bad](https://github.com/LinkForty/core/commit/3573bad)), closes [#45](https://github.com/LinkForty/core/issues/45)

## <small>1.22.3 (2026-09-04)</small>

* fix(attribution): match deferred installs against their click (#44) ([7fb0c45](https://github.com/LinkForty/core/commit/7fb0c45)), closes [#44](https://github.com/LinkForty/core/issues/44)

## <small>1.22.2 (2026-09-04)</small>

* fix(preview): serve Open Graph to iMessage, Reddit and Bluesky scrapers (#42) ([0897627](https://github.com/LinkForty/core/commit/0897627)), closes [#42](https://github.com/LinkForty/core/issues/42)

## <small>1.22.1 (2026-09-01)</small>

* fix(analytics): record link-configured UTMs on click events (#43) ([7386c8e](https://github.com/LinkForty/core/commit/7386c8e)), closes [#43](https://github.com/LinkForty/core/issues/43)

## 1.22.0 (2026-08-25)

* feat(sdk): project install and resolve deep links through one shape (#41) ([b7b00ad](https://github.com/LinkForty/core/commit/b7b00ad)), closes [#41](https://github.com/LinkForty/core/issues/41)

## 1.21.0 (2026-08-11)

* feat(redirect): link safety states and owner-restriction gate (#37) ([d6fb21d](https://github.com/LinkForty/core/commit/d6fb21d)), closes [#37](https://github.com/LinkForty/core/issues/37)
* @onamfc has signed the CLA in LinkForty/core#37 ([b25ffa1](https://github.com/LinkForty/core/commit/b25ffa1)), closes [LinkForty/core#37](https://github.com/LinkForty/core/issues/37)
* ci: seed the CLA signature file so the action can read it (#40) ([a84d1bb](https://github.com/LinkForty/core/commit/a84d1bb)), closes [#40](https://github.com/LinkForty/core/issues/40) [#39](https://github.com/LinkForty/core/issues/39)

## <small>1.20.1 (2026-08-11)</small>

* fix(docker): create the organizations table core's redirect depends on (#38) ([d7410fb](https://github.com/LinkForty/core/commit/d7410fb)), closes [#38](https://github.com/LinkForty/core/issues/38) [#35](https://github.com/LinkForty/core/issues/35)
* ci: point the CLA action at a branch that exists (#39) ([a3b2415](https://github.com/LinkForty/core/commit/a3b2415)), closes [#39](https://github.com/LinkForty/core/issues/39) [#34](https://github.com/LinkForty/core/issues/34) [#36](https://github.com/LinkForty/core/issues/36) [#37](https://github.com/LinkForty/core/issues/37) [#38](https://github.com/LinkForty/core/issues/38)
* chore: remove unused backfill scripts (bot-flags, attribution) (#33) ([5b8b047](https://github.com/LinkForty/core/commit/5b8b047)), closes [#33](https://github.com/LinkForty/core/issues/33)

## 1.20.0 (2026-07-01)

* feat: record install attribution method and matched signals (#32) ([b82dce4](https://github.com/LinkForty/core/commit/b82dce4)), closes [#32](https://github.com/LinkForty/core/issues/32)

## 1.19.0 (2026-07-01)

* feat: classify and exclude bot traffic at click ingestion (#31) ([d9ddefa](https://github.com/LinkForty/core/commit/d9ddefa)), closes [#31](https://github.com/LinkForty/core/issues/31)

## 1.18.0 (2026-06-19)

* feat(redirect): optional click-id passthrough on web destinations (#30) ([728d9cd](https://github.com/LinkForty/core/commit/728d9cd)), closes [#30](https://github.com/LinkForty/core/issues/30)
* chore(sdk): genericize appToken comment (no private-product references) (#29) ([af69880](https://github.com/LinkForty/core/commit/af69880)), closes [#29](https://github.com/LinkForty/core/issues/29)

## 1.17.0 (2026-06-08)

* feat(sdk): capture SDK name + version on install and events (#28) ([c38f10f](https://github.com/LinkForty/core/commit/c38f10f)), closes [#28](https://github.com/LinkForty/core/issues/28)

## 1.16.0 (2026-06-08)

* feat(sdk): persist last-click attribution on in-app events (#27) ([24dff3e](https://github.com/LinkForty/core/commit/24dff3e)), closes [#27](https://github.com/LinkForty/core/issues/27)

## <small>1.15.2 (2026-06-04)</small>

* fix(attribution): ignore shared/NAT IPs in fingerprint matching + support CDN client-IP header (#26) ([58684e1](https://github.com/LinkForty/core/commit/58684e1)), closes [#26](https://github.com/LinkForty/core/issues/26)

## <small>1.15.1 (2026-05-04)</small>

* docs(sdk-spec): document optional appToken for Cloud install scoping (#25) ([9bf399c](https://github.com/LinkForty/core/commit/9bf399c)), closes [#25](https://github.com/LinkForty/core/issues/25) [#24](https://github.com/LinkForty/core/issues/24)

## 1.15.0 (2026-05-04)

* feat(sdk): accept optional appToken on /api/sdk/v1/install (#24) ([1e68a0b](https://github.com/LinkForty/core/commit/1e68a0b)), closes [#24](https://github.com/LinkForty/core/issues/24)

## <small>1.14.7 (2026-04-27)</small>

* ci: drop unneeded npm@latest update step ([4ccffbe](https://github.com/LinkForty/core/commit/4ccffbe))
* fix(redirect): browser-aware mobile fallback so regular browsers go to App Store (#23) ([0c84eee](https://github.com/LinkForty/core/commit/0c84eee)), closes [#23](https://github.com/LinkForty/core/issues/23)
* FIX: Adding engines to prevent installation unsupported nodejs versions (#14) ([e6efcf6](https://github.com/LinkForty/core/commit/e6efcf6)), closes [#14](https://github.com/LinkForty/core/issues/14)

## <small>1.14.6 (2026-04-01)</small>

* fix: remove competitor pricing ([1c2351b](https://github.com/LinkForty/core/commit/1c2351b))

## <small>1.14.5 (2026-04-01)</small>

* fix: prioritize web fallback over app store URL in redirect handler ([6345b99](https://github.com/LinkForty/core/commit/6345b99))

## <small>1.14.4 (2026-03-30)</small>

* Merge pull request #13 from fantaJinMode/qrcode_types_to_dev_dependencies ([c6e803f](https://github.com/LinkForty/core/commit/c6e803f)), closes [#13](https://github.com/LinkForty/core/issues/13)
* FIX: Adding @types/qqrcode to dev dependencies ([8c15a05](https://github.com/LinkForty/core/commit/8c15a05))

## <small>1.14.3 (2026-03-27)</small>

* Merge pull request #11 from fantaJinMode/jsdoc_comments_for_exported_func ([c75ac54](https://github.com/LinkForty/core/commit/c75ac54)), closes [#11](https://github.com/LinkForty/core/issues/11)
* FIX: JSDoc comments for exported function ([ab76241](https://github.com/LinkForty/core/commit/ab76241))

## <small>1.14.2 (2026-03-26)</small>

* fix(ci): remove dist asset uploads from GitHub releases ([99b669b](https://github.com/LinkForty/core/commit/99b669b))

## <small>1.14.1 (2026-03-26)</small>

* Clean up features from README ([02141a0](https://github.com/LinkForty/core/commit/02141a0))
* Merge pull request #20 from RaoUsama7/fix/link-cache-invalidation ([74febe4](https://github.com/LinkForty/core/commit/74febe4)), closes [#20](https://github.com/LinkForty/core/issues/20)
* Merge pull request #21 from RaoUsama7/fix/client-ip-followup ([cdea12c](https://github.com/LinkForty/core/commit/cdea12c)), closes [#21](https://github.com/LinkForty/core/issues/21)
* Update README.md (#19) ([9b7dd91](https://github.com/LinkForty/core/commit/9b7dd91)), closes [#19](https://github.com/LinkForty/core/issues/19)
* fix(cache): invalidate link resolution cache on update and delete ([151af71](https://github.com/LinkForty/core/commit/151af71))
* fix(cache): invalidate link resolution cache on update and delete ([7c2510a](https://github.com/LinkForty/core/commit/7c2510a))

## 1.14.0 (2026-03-23)

* feat: extend interstitial page to all mobile requests and preserve URL fragments ([9b20190](https://github.com/LinkForty/core/commit/9b20190))

## <small>1.13.7 (2026-03-16)</small>

* fix: implement URL fallback chain in redirect handler to prevent 500 errors (#17) ([3e3ee12](https://github.com/LinkForty/core/commit/3e3ee12)), closes [#17](https://github.com/LinkForty/core/issues/17)

## <small>1.13.6 (2026-03-16)</small>

* fix: correct repository URL casing for npm provenance verification ([4e0487a](https://github.com/LinkForty/core/commit/4e0487a))

## <small>1.13.5 (2026-03-16)</small>

* fix: update release workflow for npm trusted publishing with OIDC ([b26ad63](https://github.com/linkforty/core/commit/b26ad63))
* fix: upgrade @semantic-release/npm to v13 for OIDC trusted publishing support ([386048a](https://github.com/linkforty/core/commit/386048a))
* fix: upgrade semantic-release to v25 for OIDC trusted publishing ([1050651](https://github.com/linkforty/core/commit/1050651))

## [1.13.4](https://github.com/linkforty/core/compare/v1.13.3...v1.13.4) (2026-03-16)


### Bug Fixes

* **server:** trust proxy and trusted client IP for redirect and attribution ([#10](https://github.com/linkforty/core/issues/10)) ([de12521](https://github.com/linkforty/core/commit/de12521699bb08ece3d9afa49375546da97525ab))

## [1.13.3](https://github.com/linkforty/core/compare/v1.13.2...v1.13.3) (2026-03-13)


### Documentation

* add User Identity section and update SDK spec for setExternalUserId ([735bf72](https://github.com/linkforty/core/commit/735bf72bbe27dd822b2a02215c67278c19951f67)), closes [#8](https://github.com/linkforty/core/issues/8)

## [1.13.2](https://github.com/linkforty/core/compare/v1.13.1...v1.13.2) (2026-03-10)


### Bug Fixes

* restore .js extension in fingerprint.ts database import for ESM resolution ([486cd65](https://github.com/linkforty/core/commit/486cd654a8cf91363009547df2183012c80602af))

## [1.13.1](https://github.com/linkforty/core/compare/v1.13.0...v1.13.1) (2026-03-10)


### Bug Fixes

* use vitest Mock type for db.query mock to fix CI type errors ([86237e1](https://github.com/linkforty/core/commit/86237e1e8092ebd330247864a1738776a2e2f71d))

## [1.13.0](https://github.com/linkforty/core/compare/v1.12.2...v1.13.0) (2026-03-10)


### Features

* add sdk_event webhook event type ([3a2809f](https://github.com/linkforty/core/commit/3a2809f164fadd4b8863a38dc151e5a5db9beb00))

## [1.12.2](https://github.com/linkforty/core/compare/v1.12.1...v1.12.2) (2026-03-04)


### Documentation

* add revenue event convention to SDK event endpoint comment ([5880109](https://github.com/linkforty/core/commit/588010969ad20a006c76e17aca5b8577ae2a7745))

## [1.6.6](https://github.com/linkforty/core/compare/v1.6.5...v1.6.6) (2026-03-03)


### Documentation

* require template ID for SDK link creation ([#4](https://github.com/linkforty/core/issues/4)) ([bff8420](https://github.com/linkforty/core/commit/bff8420))

## [1.6.5](https://github.com/linkforty/core/compare/v1.6.4...v1.6.5) (2026-03-02)


### Bug Fixes

* rename ios_url/android_url to ios_app_store_url/android_app_store_url in SQL queries ([#3](https://github.com/linkforty/core/issues/3)) ([49f52c0](https://github.com/linkforty/core/commit/49f52c0d4ee78af416288c219b3c24c1ee24145d))

## [1.6.4](https://github.com/linkforty/core/compare/v1.6.3...v1.6.4) (2026-02-28)


### Documentation

* add Docker Hub overview with competitor positioning ([48353b9](https://github.com/linkforty/core/commit/48353b9e2aa4099db65a78464c70332a04d8dbdb))
* remove shields.io badge from Docker Hub overview ([33c5f20](https://github.com/linkforty/core/commit/33c5f2024ca2e918ea28c2c77bbe665d3109dfc6))

## [1.6.3](https://github.com/linkforty/core/compare/v1.6.2...v1.6.3) (2026-02-27)


### Documentation

* optimize README for LLM discoverability and fix SDK listings ([2804f7e](https://github.com/linkforty/core/commit/2804f7ec0c57e67b4b8a889da83478b7a7742b49))

## [1.6.2](https://github.com/linkforty/core/compare/v1.6.1...v1.6.2) (2026-02-27)


### Documentation

* add llms.txt for LLM-optimized integration reference ([52c95dd](https://github.com/linkforty/core/commit/52c95dde70f88002e1f31cf69b7be8b15736492c))

## [1.6.1](https://github.com/linkforty/core/compare/v1.6.0...v1.6.1) (2026-02-25)


### Documentation

* add SDK feature specification for contributors ([9272bb7](https://github.com/linkforty/core/commit/9272bb7fec6c94e571947984496f76c8f8eb6e63))

# Changelog

All notable changes to this project will be documented in this file. This project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Automated releases are managed by [semantic-release](https://github.com/semantic-release/semantic-release).

## 1.6.0 (2026-02-20)

### Features

* **Add link templates** — New `link_templates` table and full CRUD API (`GET/POST/PUT/DELETE /api/templates`, `PUT /api/templates/:id/set-default`). Templates provide reusable default settings (platform URLs, UTM parameters, targeting rules, attribution windows) that are applied when creating links. Auto-generates unique 8-character alphanumeric slugs for template-based short URLs (`/:templateSlug/:shortCode`).
* **Add `templateId` to link creation** — Links can now be assigned to a template via the optional `templateId` field. Template slug is included in link query responses as `template_slug`.
* **Add `LinkTemplate`, `LinkTemplateSettings`, `CreateTemplateRequest`, `UpdateTemplateRequest` types** — New TypeScript interfaces for template management, exported from `@linkforty/core/types`.

## 1.5.1 (2026-02-20)

### Documentation

* **Rewrite README for v1.5.0 framework changes** — Updated description to reflect framework-first philosophy, removed `users` table from schema docs, made `userId` optional in all API examples, added missing endpoints (webhooks, QR codes, SDK, debug, well-known, OG preview), added missing database tables (device_fingerprints, install_events, in_app_events, webhooks), fixed field names (`iosAppStoreUrl`/`androidAppStoreUrl`), fixed SDK package name to `@linkforty/mobile-sdk-react-native`

## 1.5.0 (2026-02-20)

### BREAKING CHANGES - Making Core less opinionated

* **Remove `users` table from Core** — Core no longer creates or manages a `users` table. Authentication and user management are now the consumer's responsibility, aligning Core with a framework-first philosophy (bring your own auth). Consumers that relied on Core's `users` table must create it themselves before any tables that reference `users(id)`.
* **Make `user_id` nullable on `links` and `webhooks` tables** — The `user_id` column on both `links` and `webhooks` is now nullable with no foreign key constraint. This enables single-tenant usage without a user model.
* **Remove `User`, `Organization`, `AppConfig`, and `OrganizationSettings` types** — These Cloud-only types have been removed from `@linkforty/core/types`. Consumers that imported them must define their own.

### Features

* **Optional `userId` across all API endpoints** — All link, analytics, webhook, and debug endpoints now accept `userId` as an optional parameter. When provided, queries are scoped to that user (multi-tenant mode). When omitted, all records are accessible (single-tenant mode).
* **Single-tenant mode** — Core can now be used without any user/auth model. Create and manage links, view analytics, and configure webhooks without providing a `userId`.
* **WebSocket live debug stream no longer requires `userId`** — When `userId` is omitted, the `/api/debug/live` WebSocket streams all click events.

### Removed

* `users` table DDL and `idx_users_email` index from `initializeDatabase()`
* `JWT_SECRET` and email configuration sections from `.env.example`
* `User`, `Organization`, `AppConfig`, `OrganizationSettings` interfaces from types

## 1.4.4 (2026-02-11)

### Features

* Add SDK resolve endpoint for App Links and Universal Links deep linking (`GET /api/sdk/v1/resolve/:shortCode` and `GET /api/sdk/v1/resolve/:templateSlug/:shortCode`) — returns deep link data as JSON when the mobile OS intercepts a LinkForty URL before the server can process the redirect
* Include `deep_link_parameters` in deferred deep linking responses from `/api/sdk/v1/install` and `/api/sdk/v1/attribution/:fingerprint`

### Bug Fixes

* Fix deferred deep links not returning custom parameters — the install attribution query now selects `deep_link_parameters` from the links table and includes them in the SDK response

## 1.0.0 (2025-12-11)

### Features

* Add debugging and testing routes for link validation ([c51d68c](https://github.com/linkforty/core/commit/c51d68c60cf4fb9d6536739d05d0372a44ec671c))
* Add deferred deep linking with probabilistic fingerprint matching ([03c1d3e](https://github.com/linkforty/core/commit/03c1d3e3f249ceda82f810885603b14b3b1bcb32))
* Add event emitter for real-time click event streaming ([5641adf](https://github.com/linkforty/core/commit/5641adfb61c4770d2bca521ef62d968eb92c8d43))
* Add OG tags and attribution windows to link API ([0b3cd3c](https://github.com/linkforty/core/commit/0b3cd3c218a3ef02eaaca262b14887ba43748780))
* Add Open Graph preview route for social media scrapers ([1402d65](https://github.com/linkforty/core/commit/1402d655ca7d644be98e9bd2f811daab16c1e730))
* Add Open Graph tags, attribution windows, and description to links schema ([ed6575f](https://github.com/linkforty/core/commit/ed6575fdb456d5a07a4b09004618e8598f71b479))
* Add QR code generation for short links ([3601b2c](https://github.com/linkforty/core/commit/3601b2c7813633c19a389899b6d5eedcd9ed3e1e))
* Emit real-time click events and fix device detection ([331900c](https://github.com/linkforty/core/commit/331900ce0bb8e84119b09ac2471e633a960dcfe3))
* Export new routes and modules ([6e874bb](https://github.com/linkforty/core/commit/6e874bbe68415973698364e3465d77be2b7618d2))
* Update Link types with OG tags and attribution windows ([5fa2686](https://github.com/linkforty/core/commit/5fa268646d3f57b99cefaa0ce1c06ecfb849b45c))


### Bug Fixes

* Remove Cloud-only webhook-logger and add missing types ([e9668c4](https://github.com/linkforty/core/commit/e9668c4841cd021745b08937962ba7a879f09521))
* Use compatible Fastify WebSocket version and fix module output ([970cd8c](https://github.com/linkforty/core/commit/970cd8ccd486c411dbd68912b66838a077eba68d))
* Use SHORTLINK_DOMAIN env var for QR code URLs ([72d9f69](https://github.com/linkforty/core/commit/72d9f69244708aa0aa3e2c8442f0cd4f7edca119))


### Documentation

* add CI and code coverage badges to README ([2903a34](https://github.com/linkforty/core/commit/2903a3444bb62a80f04f71feed0b8dd8783b52d0))
* add comprehensive CI/CD and contribution documentation ([dcb4c5b](https://github.com/linkforty/core/commit/dcb4c5bf79f43aac89b507ec7a0d2c7e717ad944))
