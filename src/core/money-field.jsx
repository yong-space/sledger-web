import TextField from '@mui/material/TextField';
import { useLayoutEffect, useRef, useState } from 'react';
import { formatDecimal, restrictFormat } from '../util/formatters';

// Money input: plain digits while editing (all selected on focus), thousands separators
// once you leave it. The plain value is what callers hold and what the form submits,
// through a hidden input, so nothing downstream ever parses a comma.
const MoneyField = ({ name, value, onChange, allowNegative = false, slotProps, ...props }) => {
    const [ focused, setFocused ] = useState(false);
    const inputRef = useRef(null);
    const plain = value ?? '';
    const shown = focused || plain === '' || isNaN(Number(plain)) ? plain : formatDecimal(plain);

    // Swapping the formatted text for the plain value drops any selection, so select it all
    // straight after the swap. A click that focuses the field would then place the caret on
    // mouseup, so that one mouseup is cancelled.
    const focusedByClick = useRef(false);
    useLayoutEffect(() => {
        if (focused) {
            inputRef.current?.select();
        }
    }, [ focused ]);

    const handleChange = ({ target }) =>
        onChange?.({ target: { name, value: restrictFormat(target.value, allowNegative) } });

    return (
        <>
            <TextField
                {...props}
                value={shown}
                onChange={handleChange}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onMouseDown={() => { focusedByClick.current = !focused; }}
                onMouseUp={(e) => {
                    if (focusedByClick.current) {
                        e.preventDefault();
                        focusedByClick.current = false;
                    }
                }}
                inputRef={inputRef}
                slotProps={{ ...slotProps, htmlInput: { inputMode: 'decimal', ...slotProps?.htmlInput } }}
            />
            { name && <input type="hidden" name={name} value={plain} /> }
        </>
    );
};

export default MoneyField;
