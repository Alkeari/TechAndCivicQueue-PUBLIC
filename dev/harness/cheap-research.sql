-- Development only: every Technology and Civic costs 1, so a short run reaches Future Tech and Future Civic and repeats them.
UPDATE ProgressionTreeNodes SET Cost = 1;
UPDATE ProgressionTreeNodes SET RepeatableCostProgressionParam1 = 1 WHERE Repeatable = 1;
