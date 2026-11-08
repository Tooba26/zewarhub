/**
 * The EICAR antivirus test file: harmless, but every scanner reports it. It is assembled at run time
 * so that this source file is not itself flagged and quarantined by antivirus on developer machines.
 * The backslash is built from its character code, so no escaping can silently drop it.
 */
export const EICAR_TEST_STRING = [
  'X5O!P%@AP[4',
  String.fromCharCode(92),
  'PZX54(P^)7CC)7}$',
  'EICAR-STANDARD-',
  'ANTIVIRUS-TEST-FILE!$H+H*',
].join('');
