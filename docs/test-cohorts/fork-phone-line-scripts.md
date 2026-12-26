# The fork's phone line script tests

`tests/fork-phone-key.test.ts` and `tests/fork-phone-tart.test.ts` are integration files, since they start processes.
The first runs `fork/phone-key.sh` as ZM4's forced command against a stand-in runner-up.
The second runs `fork/phone-tart.sh` against stand-in `tart` and `caffeinate` programs joined by a named pipe.
Both keep the 5 s default budget.
