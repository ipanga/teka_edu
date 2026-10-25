# GS introduction-stage rebalancing (1 = Sep-Oct, 2 = Nov-Dec, 3 = Jan-Feb, 4 = Mar-mid Apr).
# Rationale: a five-year-old can begin most foundational objectives early; only genuinely late,
# integrative objectives remain in stage 4 so every target keeps a long spiral span.
P = 'TK-GS-'
STAGE_GS = {
    # stage 1 (foundations from September)
    P + 'LNG-SYN-01': 1, P + 'LNG-DIS-01': 1, P + 'LNG-DIS-03': 1, P + 'LNG-PHE-01': 1, P + 'LNG-PHM-01': 1,
    P + 'LNG-PHM-02': 1, P + 'LNG-ORE-01': 1, P + 'LNG-ORE-03': 1, P + 'LNG-DIV-01': 1,
    P + 'MTH-QTY-05': 1, P + 'MTH-QTY-06': 1, P + 'MTH-RNG-01': 1, P + 'MTH-FRM-02': 1,
    P + 'PHY-DEP-01': 1, P + 'PHY-DEP-02': 1, P + 'PHY-EQU-01': 1,
    P + 'ART-DES-01': 1, P + 'ART-VOX-01': 1, P + 'ART-INS-01': 1, P + 'ART-ECO-01': 1, P + 'ART-PRA-02': 1,
    P + 'ART-GRA-01': 1,
    P + 'TSP-TRP-01': 1, P + 'TSP-TRP-03': 1, P + 'TSP-DUR-01': 1, P + 'TSP-EXS-01': 1, P + 'TSP-ENV-01': 1,
    P + 'VIV-ANI-01': 1, P + 'VIV-ANI-02': 1, P + 'VIV-COR-01': 1, P + 'VIV-MAT-04': 1,
    # stage 2
    P + 'LNG-SUP-01': 2, P + 'LNG-CMP-04': 2, P + 'LNG-DIV-02': 2,
    P + 'MTH-QTY-09': 2, P + 'MTH-PRB-05': 2, P + 'MTH-FRM-01': 2, P + 'MTH-GRD-01': 2, P + 'MTH-GRD-04': 2,
    P + 'MTH-MOT-01': 2,
    P + 'PHY-DEP-03': 2, P + 'PHY-EXP-01': 2, P + 'PHY-COO-01': 2, P + 'PHY-COO-02': 2,
    P + 'ART-DES-04': 2, P + 'ART-VOL-01': 2, P + 'ART-IMG-01': 2, P + 'ART-VOX-02': 2, P + 'ART-ECO-02': 2,
    P + 'ART-ECO-03': 2, P + 'ART-SPE-01': 2,
    P + 'TSP-TRP-04': 2, P + 'TSP-TRP-05': 2, P + 'TSP-EXS-03': 2, P + 'TSP-EXS-05': 2, P + 'TSP-EXS-07': 2,
    P + 'TSP-ENV-03': 2,
    P + 'VIV-OBJ-01': 2,
    # stage 3 (moved forward from stage 4)
    P + 'LNG-PRE-04': 3, P + 'MTH-FRM-05': 3, P + 'MTH-GRD-03': 3, P + 'MTH-GRD-05': 3, P + 'MTH-MOT-03': 3,
    P + 'PHY-DEP-05': 3, P + 'PHY-EXP-04': 3, P + 'ART-GRA-03': 3, P + 'ART-VOL-02': 3, P + 'ART-IMG-02': 3,
    P + 'TSP-DUR-03': 3, P + 'TSP-EXS-06': 3, P + 'TSP-REP-05': 3, P + 'VIV-ANI-04': 3, P + 'VIV-OBJ-02': 3,
    P + 'EVR-SOC-01': 3,
    # EVAR spread across the year (avoid a single-month block)
    P + 'EVR-CRP-01': 1, P + 'EVR-SOC-02': 1,
    P + 'EVR-REL-01': 2, P + 'EVR-REL-03': 2, P + 'EVR-CRP-03': 2, P + 'EVR-SOC-03': 2,
    P + 'EVR-CRP-02': 3, P + 'EVR-REL-02': 3,
    P + 'LNG-PRE-06': 3,  # short writing projects can start in Jan-Feb
    P + 'MTH-PRB-04': 3,
    P + 'LNG-PRE-05': 3,
    P + 'TSP-CHR-02': 3,  # anteriority in stories (imparfait/plus-que-parfait) from Jan-Feb
    P + 'TSP-CHR-04': 3,  # time connectors in invented stories from Jan-Feb  # noticing capitals/full stops/spaces can start in Jan-Feb  # comparison problems (concordant first) from Jan-Feb
}

STAGE_PS = {
    'TK-PS-MTH-QTY-04': 1,  # make a collection of 2-3: gentle, concrete, needed for weekly maths from September
    'TK-PS-MTH-FRM-01': 1,  # shape sorting by sight/touch: play-based, no naming required
    # spread PS introductions across the year (later-sequence objectives move to Jan-Feb or Mar-Apr)
    'TK-PS-LNG-SYN-03': 3, 'TK-PS-LNG-PHE-02': 3, 'TK-PS-MTH-MOT-01': 3, 'TK-PS-ART-IMG-02': 3,
    'TK-PS-ART-INS-03': 3, 'TK-PS-ART-PRA-01': 3, 'TK-PS-TSP-EXS-06': 3, 'TK-PS-TSP-DUR-03': 3,
    'TK-PS-VIV-MAT-03': 3, 'TK-PS-VIV-OBJ-02': 3, 'TK-PS-PHY-EXP-03': 3, 'TK-PS-PHY-COO-02': 3,
    'TK-PS-LNG-PRE-02': 4, 'TK-PS-LNG-LNM-01': 4, 'TK-PS-TSP-CHR-05': 4, 'TK-PS-TSP-REP-02': 4,
    'TK-PS-VIV-ANI-02': 4, 'TK-PS-ART-SPE-02': 4, 'TK-PS-MTH-GRD-02': 4, 'TK-PS-MTH-FRM-03': 4,
}
