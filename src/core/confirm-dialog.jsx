import Button from '@mui/material/Button';
import Dialog from './dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import state from '../core/state';

const ConfirmDialog = ({ open, setOpen, title, message, confirm, maxWidth = 'sm' }) => {
    const loading = state.useState(state.loading)[0];
    const close = () => {
        if (!loading) {
            setOpen(false);
        }
    };
    return (
        <Dialog
            open={open}
            onClose={close}
            maxWidth={maxWidth}
            aria-labelledby="confirm-dialog-title"
            aria-describedby="confirm-dialog-description"
        >
            <DialogTitle id="confirm-dialog-title">
                {title}
            </DialogTitle>
            <DialogContent>
                {/* a div, not the default <p>, when the message is markup such as a table */}
                <DialogContentText id="confirm-dialog-description" component={typeof message === 'string' ? 'p' : 'div'}>
                    {message}
                </DialogContentText>
            </DialogContent>
            <DialogActions>
                <Button variant="contained" color="error" onClick={confirm} loading={loading}>
                    Confirm
                </Button>
                <Button variant="contained" onClick={() => setOpen(false)} autoFocus disabled={loading}>
                    Cancel
                </Button>
            </DialogActions>
        </Dialog>
    );
};
export default ConfirmDialog;
